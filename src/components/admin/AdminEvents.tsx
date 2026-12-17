import { useAdminRefresh, useRegisterAdminRefresh } from "./adminRefresh";
import React, { useState, useEffect, useRef, useId } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Plus, Trash2, Edit, Calendar, Users } from "lucide-react";
import { useAppLanguage } from "@/lib/app-language";
import { eventDateTimeInput, formatEventTime, parseLocalEventDateTime } from "@/lib/event-time";
import { L } from "../content/lang";
import { useToast } from "@/hooks/use-toast";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { ScrollArea } from "@/components/ui/scroll-area";

interface Event {
  id: string;
  title: string;
  description?: string;
  event_date: string;
  location?: string;
  is_online: boolean;
  is_active: boolean;
  rsvp_count?: number;
}

interface Attendee {
  id: string;
  user_id: string;
  created_at: string;
  profile?: {
    username: string;
    email: string;
  };
}

export function AdminEvents() {
  const { language } = useAppLanguage();
  const t = (en: string, es: string, pt: string) => L(language, en, es, pt);
  const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const dateErrorId = useId();
  const [dateError, setDateError] = useState("");
  const [saving, setSaving] = useState(false);
  const pendingSave = useRef(false);
  const [events, setEvents] = useState<Event[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<Event | null>(null);
  const [formData, setFormData] = useState({
    title: "",
    description: "",
    event_date: "",
    location: "",
    is_online: false
  });
  const [attendeesDialogOpen, setAttendeesDialogOpen] = useState(false);
  const [selectedEventAttendees, setSelectedEventAttendees] = useState<Attendee[]>([]);
  const [selectedEventTitle, setSelectedEventTitle] = useState("");
  const { toast } = useToast();

  useEffect(() => {
    fetchEvents();
  }, []);

  const { run: readForRefresh, afterWrite } = useAdminRefresh();
  const loadSnapshot = async () => {
    const { data, error } = await supabase
      .from("events")
      .select("*")
      .order("event_date", { ascending: true });

    if (error) {
      toast({ title: t("Could not load events", "No se pudieron cargar los eventos", "Não foi possível carregar os eventos"), variant: "destructive" });
    } else {
      setEvents(data || []);
    }
  };
  const fetchEvents = (afterMutation = false) => (afterMutation ? afterWrite : readForRefresh)(loadSnapshot);
  useRegisterAdminRefresh(() => fetchEvents());

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pendingSave.current) return;
    setDateError("");
    const { event_date: local, ...details } = formData;
    const changed = !editingEvent || eventDateTimeInput(editingEvent.event_date) !== local;
    let eventDate: string | undefined;
    if (changed) {
      const entered = parseLocalEventDateTime(local);
      if (entered.status !== "valid") {
        setDateError(entered.status === "ambiguous"
          ? t("This time occurs twice because the clocks change. Choose a different time.", "Esta hora ocurre dos veces por el cambio de horario. Elige otra hora.", "Este horário ocorre duas vezes devido à mudança de hora. Escolha outro horário.")
          : t("This time does not exist or is invalid in your device’s time zone. Choose another time.", "Esta hora no existe o no es válida en la zona horaria de tu dispositivo. Elige otra hora.", "Este horário não existe ou é inválido no fuso do seu dispositivo. Escolha outro horário."));
        return;
      }
      eventDate = entered.iso;
    }

    pendingSave.current = true;
    setSaving(true);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      // A title/location edit should never rewrite the original event instant.
      const result = editingEvent
        ? await supabase.from("events").update(eventDate ? {...details,event_date:eventDate} : details)
          .eq("id", editingEvent.id).select("id").abortSignal(controller.signal).maybeSingle()
        : await supabase.from("events").insert({...details,event_date:eventDate!}).select("id").abortSignal(controller.signal).maybeSingle();
      if (result.error || !result.data?.id || (editingEvent && result.data.id !== editingEvent.id)) {
        throw new Error("event_write_not_confirmed");
      }
      toast({ title: editingEvent
        ? t("Event updated", "Evento actualizado", "Evento atualizado")
        : t("Event created", "Evento creado", "Evento criado") });
      resetForm();
      void fetchEvents(true);
    } catch {
      toast({
        title: t("Could not save the event.", "No se pudo guardar el evento.", "Não foi possível salvar o evento."),
        description: t("Check the event list before trying again.", "Revisa la lista de eventos antes de volver a intentarlo.", "Confira a lista de eventos antes de tentar novamente."),
        variant: "destructive",
      });
    } finally {
      clearTimeout(timer);
      pendingSave.current = false;
      setSaving(false);
    }
  };

  const resetForm = () => {
    setIsOpen(false);
    setDateError("");
    setEditingEvent(null);
    setFormData({
      title: "",
      description: "",
      event_date: "",
      location: "",
      is_online: false
    });
  };

  const handleDelete = async (id: string) => {
    const { error } = await supabase
      .from("events")
      .delete()
      .eq("id", id);

    if (error) {
      toast({ title: t("Could not delete the event", "No se pudo eliminar el evento", "Não foi possível excluir o evento"), variant: "destructive" });
    } else {
      toast({ title: t("Event deleted", "Evento eliminado", "Evento excluído") });
      fetchEvents(true);
    }
  };

  const fetchAttendees = async (eventId: string, eventTitle: string) => {
    setSelectedEventTitle(eventTitle);
    
    const { data, error } = await supabase.rpc("admin_event_attendee_profiles", { p_event_id: eventId });
    // Before the database migration, keep the roster usable without asking
    // the broadly readable profile endpoint for private email.
    if (error?.code === "PGRST202" || error?.code === "42883") {
      const { data: rsvps, error: readError } = await supabase.from("event_rsvps")
        .select("id,user_id,created_at").eq("event_id", eventId);
      if (!readError) {
        const ids = [...new Set((rsvps ?? []).map(rsvp => rsvp.user_id))];
        const {data: names} = ids.length
          ? await supabase.from("profiles").select("id,username").in("id", ids)
          : {data: []};
        const labels = new Map((names ?? []).map(person => [person.id, person.username]));
        setSelectedEventAttendees((rsvps ?? []).map(rsvp => ({
          ...rsvp, profile: {username: labels.get(rsvp.user_id) ?? "", email: ""},
        })));
        setAttendeesDialogOpen(true);
        return;
      }
    }
    if (error) {
      toast({ title: t("Could not load attendees", "No se pudieron cargar los asistentes", "Não foi possível carregar os participantes"), variant: "destructive" });
      return;
    }

    setSelectedEventAttendees((data ?? []).map(({username, email, ...rsvp}) => ({
      ...rsvp,
      profile: username != null || email != null ? {username: username ?? "", email: email ?? ""} : undefined,
    })));
    setAttendeesDialogOpen(true);
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <h2 className="text-2xl font-bold">{t("Manage Events", "Administrar Eventos", "Gerenciar eventos")}</h2>
        <Dialog open={isOpen} onOpenChange={open => { if (!pendingSave.current) setIsOpen(open); }}>
          <DialogTrigger asChild>
            <Button onClick={resetForm}>
              <Plus className="w-4 h-4 mr-2" />
              {t("Add Event", "Agregar Evento", "Adicionar evento")}
            </Button>
          </DialogTrigger>
          <DialogContent className="w-[calc(100%-1.5rem)] max-w-2xl max-h-[calc(100dvh-2rem)] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>
                {editingEvent ? t("Edit Event", "Editar Evento", "Editar evento") : t("Add Event", "Agregar Evento", "Adicionar evento")}
              </DialogTitle>
            </DialogHeader>
            <form onSubmit={handleSubmit} className="space-y-4">
              <Input
                placeholder={t("Title", "Título", "Título")}
                value={formData.title}
                onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                required
              />
              <Textarea
                placeholder={t("Description", "Descripción", "Descrição")}
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              />
              <Input
                type="datetime-local"
                aria-label={t("Date and time", "Fecha y hora", "Data e hora")}
                aria-describedby={dateErrorId}
                aria-invalid={!!dateError}
                value={formData.event_date}
                onChange={(e) => { setDateError(""); setFormData({ ...formData, event_date: e.target.value }); }}
                required
              />
              <div id={dateErrorId} className="text-xs text-muted-foreground">
                {t("Device time zone", "Zona horaria del dispositivo", "Fuso horário do dispositivo")}: {localZone}
                {dateError && <p role="alert" className="mt-1 text-destructive">{dateError}</p>}
              </div>
              <Input
                placeholder={t("Location", "Ubicación", "Local")}
                value={formData.location}
                onChange={(e) => setFormData({ ...formData, location: e.target.value })}
              />
              <div className="flex items-center gap-2">
                <Switch
                  checked={formData.is_online}
                  onCheckedChange={(checked) => setFormData({ ...formData, is_online: checked })}
                />
                <label>{t("Online Event", "Evento En Línea", "Evento on-line")}</label>
              </div>
              <Button type="submit" className="w-full min-h-11" disabled={saving}>
                {editingEvent ? t("Update", "Actualizar", "Atualizar") : t("Create", "Crear", "Criar")}
              </Button>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      <div className="bg-card border border-border rounded-lg overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("Title", "Título", "Título")}</TableHead>
              <TableHead>{t("Date", "Fecha", "Data")}</TableHead>
              <TableHead>{t("Location", "Ubicación", "Local")}</TableHead>
              <TableHead>{t("Type", "Tipo", "Tipo")}</TableHead>
              <TableHead>{t("Actions", "Acciones", "Ações")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {events.map((event) => (
              <TableRow key={event.id}>
                <TableCell className="font-medium">{event.title}</TableCell>
                <TableCell>
                  <span className="flex items-center gap-1">
                    <Calendar className="w-4 h-4" />
                    <time dateTime={event.event_date}>{formatEventTime(event.event_date, language) ?? "–"}</time>
                  </span>
                </TableCell>
                <TableCell>{event.location || "-"}</TableCell>
                <TableCell>
                  {event.is_online ? t("Online", "En Línea", "On-line") : t("In-Person", "Presencial", "Presencial")}
                </TableCell>
                <TableCell>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setDateError("");
                        setEditingEvent(event);
                        setFormData({
                          title: event.title,
                          description: event.description || "",
                          event_date: eventDateTimeInput(event.event_date),
                          location: event.location || "",
                          is_online: event.is_online,
                        });
                        setIsOpen(true);
                      }}
                    >
                      <Edit className="w-4 h-4 mr-1" />
                      {t("Edit", "Editar", "Editar")}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => fetchAttendees(event.id, event.title)}
                    >
                      <Users className="w-4 h-4 mr-1" />
                      {t("Attendees", "Asistentes", "Participantes")} ({event.rsvp_count || 0})
                    </Button>
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => handleDelete(event.id)}
                    >
                      <Trash2 className="w-4 h-4 mr-1" />
                      {t("Delete", "Borrar", "Excluir")}
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {/* Attendees Dialog */}
      <Dialog open={attendeesDialogOpen} onOpenChange={setAttendeesDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Users className="w-5 h-5" />
              {t("Attendees for", "Asistentes para", "Participantes de")} {selectedEventTitle}
            </DialogTitle>
          </DialogHeader>
          <ScrollArea className="max-h-[400px]">
            {selectedEventAttendees.length === 0 ? (
              <p className="text-muted-foreground text-center py-4">
                {t("No attendees yet", "Sin asistentes aún", "Ainda não há participantes")}
              </p>
            ) : (
              <div className="space-y-2">
                {selectedEventAttendees.map((attendee, index) => (
                  <div
                    key={attendee.id}
                    className="flex items-center justify-between p-3 bg-muted/50 rounded-lg"
                  >
                    <div>
                      <p className="font-medium">
                        {attendee.profile?.username || t("Unknown User", "Usuario Desconocido", "Usuário desconhecido")}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {attendee.profile?.email || "-"}
                      </p>
                    </div>
                    <span className="text-xs text-muted-foreground">#{index + 1}</span>
                  </div>
                ))}
              </div>
            )}
          </ScrollArea>
        </DialogContent>
      </Dialog>
    </div>
  );
}

