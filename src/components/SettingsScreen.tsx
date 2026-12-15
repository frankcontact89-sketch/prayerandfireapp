import React, { useEffect, useRef, useState } from "react";
import { Bell, Camera, Scale, LogOut, Languages, Moon, Sun, Trash2, Upload, User as UserIcon } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { COUNTRY_CODES, DEFAULT_COUNTRY_CODE, toE164 } from "@/lib/phone";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

interface SettingsScreenProps {
  t: (key: string) => string;
  language: string;
  setLanguage: () => void;
  userName: string;
  userEmail: string;
  onAdminClick: () => void;
  canOpenAdmin: boolean;
  onNotificationsClick: () => void;
  onLegalClick: () => void;
  onSignOut: () => void;
  onEditProfileClick?: () => void;
  isDarkMode: boolean;
  onToggleDarkMode: () => void;
  isGuest?: boolean;
  onProfileUpdated?: (avatarUrl: string | null) => void;
}

export function SettingsScreen({
  t,
  language,
  setLanguage,
  onAdminClick,
  canOpenAdmin,
  onNotificationsClick,
  onLegalClick,
  onSignOut,
  userName,
  userEmail,
  onProfileUpdated,
  isDarkMode,
  onToggleDarkMode,
  isGuest,
}: SettingsScreenProps) {
  const { toast } = useToast();
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [showImageDialog, setShowImageDialog] = useState(false);
  const [profileName, setProfileName] = useState(userName || "");
  const [profileImage, setProfileImage] = useState<string | null>(null);
  const [phone, setPhone] = useState("");
  const [phonePrivate, setPhonePrivate] = useState(true);
  const [phoneDiscoverable, setPhoneDiscoverable] = useState(false);
  const [phonePanelOpen, setPhonePanelOpen] = useState(false);
  const [countryCode, setCountryCode] = useState(DEFAULT_COUNTRY_CODE);
  const [userId, setUserId] = useState<string | null>(null);
  const [profileLoadFailed, setProfileLoadFailed] = useState(false);
  const [profileLoadAttempt, setProfileLoadAttempt] = useState(0);
  const [profileReady, setProfileReady] = useState(false);
  const persistedPhone = useRef<{ phone: string; phone_private: boolean; discoverable: boolean } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    setProfileReady(false);
    setProfileLoadFailed(false);
    setUserId(null);
    persistedPhone.current = null;
    if (isGuest) return;
    (async () => {
      try {
        const { data: { user }, error: sessionError } = await supabase.auth.getUser();
        if (cancelled) return;
        if (sessionError || !user) throw sessionError ?? new Error("No authenticated session");
        const { data: profile, error: profileError } = await supabase
          .from("profiles")
          .select("username, avatar_url, email")
          .eq("id", user.id)
          .maybeSingle();

        if (profileError) throw profileError;
        if (cancelled) return;
        let currentProfile = profile;
        if (!currentProfile) {
          const { data: inserted, error: insertError } = await supabase
            .from("profiles")
            .insert({
              id: user.id,
              username: user.email?.split("@")[0] || userName || "",
              email: user.email || userEmail || "",
            })
            .select("username, avatar_url, email")
            .single();
          if (insertError) throw insertError;
          currentProfile = inserted;
        }

        if (cancelled || !currentProfile) return;
        setProfileName(currentProfile.username || userName || "");
        const nextAvatar = currentProfile.avatar_url ? `${currentProfile.avatar_url}?t=${Date.now()}` : null;
        setProfileImage(nextAvatar);
        onProfileUpdated?.(nextAvatar);
        const { data: phoneRow, error: phoneLoadError } = await supabase
          .from("user_phone_numbers")
          .select("phone, phone_private, discoverable")
          .eq("user_id", user.id)
          .maybeSingle();
        if (phoneLoadError) throw phoneLoadError;
        if (cancelled) return;
        persistedPhone.current = phoneRow;
        setPhone(phoneRow?.phone || "");
        setPhonePrivate(phoneRow?.phone_private !== false);
        setPhoneDiscoverable(phoneRow?.discoverable === true);
        setUserId(user.id);
        setProfileReady(true);
      } catch {
        if (!cancelled) setProfileLoadFailed(true);
      }
    })();
    return () => { cancelled = true; };
  }, [userEmail, userName, onProfileUpdated, isGuest, profileLoadAttempt]);

  const uploadAvatar = async (file: File) => {
    if (!userId || !file) return;
    try {
      setSavingProfile(true);

      const safeName = file.name || `photo-${Date.now()}.jpg`;
      const fileExt = (safeName.split(".").pop() || "jpg").toLowerCase();
      const fileName = `${userId}/${Date.now()}-${Math.random().toString(36).slice(2)}.${fileExt}`;
      const { error: uploadError } = await supabase.storage
        .from("avatars")
        .upload(fileName, file, { cacheControl: "3600", upsert: true });
      if (uploadError) throw uploadError;

      const { data: { publicUrl } } = supabase.storage.from("avatars").getPublicUrl(fileName);
      const { error: updateError } = await supabase.from("profiles").update({ avatar_url: publicUrl }).eq("id", userId).select("avatar_url").single();
      if (updateError) throw updateError;

      const nextAvatar = `${publicUrl}?t=${Date.now()}`;
      setProfileImage(nextAvatar);
      onProfileUpdated?.(nextAvatar);
      toast({ title: t("success"), description: t("profilePhotoUpdated") });
    } catch (error: any) {
      toast({
        title: t("error"),
        description: error?.message || t("couldNotUploadPhoto"),
        variant: "destructive",
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    try {
      const file = e.target.files?.[0];
      if (file) await uploadAvatar(file);
    } catch (error: any) {
      toast({ title: t("error"), description: error?.message || t("couldNotUploadPhoto"), variant: "destructive" });
    } finally {
      e.target.value = "";
      setShowImageDialog(false);
    }
  };

  const isNative = (() => {
    try {
      const cap = (globalThis as any)?.Capacitor;
      return cap?.isNativePlatform?.() === true;
    } catch {
      return false;
    }
  })();

  const loadCapCamera = async (): Promise<any | null> => {
    try {
      const cap = (globalThis as any)?.Capacitor;
      const fromGlobal = cap?.Plugins?.Camera;
      if (fromGlobal) return fromGlobal;
      const spec = "@capacitor" + "/camera";
      const mod: any = await import(/* @vite-ignore */ spec);
      return mod?.Camera ?? null;
    } catch (error) {
      console.error("Capacitor camera plugin not available", error);
      return null;
    }
  };

  const uploadFromDataUrl = async (dataUrl: string, ext: string) => {
    try {
      const res = await fetch(dataUrl);
      const blob = await res.blob();
      const file = new File([blob], `photo-${Date.now()}.${ext || "jpg"}`, { type: blob.type || "image/jpeg" });
      await uploadAvatar(file);
    } catch (error: any) {
      toast({ title: t("error"), description: error?.message || t("couldNotUploadPhoto"), variant: "destructive" });
    }
  };

  const pickNative = async (source: "CAMERA" | "PHOTOS") => {
    try {
      const CapCamera = await loadCapCamera();
      if (!CapCamera) {
        if (source === "CAMERA") cameraInputRef.current?.click();
        else fileInputRef.current?.click();
        return;
      }

      try {
        const permissions = await CapCamera.checkPermissions();
        const needsPermission =
          (source === "CAMERA" && permissions.camera !== "granted") ||
          (source === "PHOTOS" && permissions.photos !== "granted" && permissions.photos !== "limited");
        if (needsPermission) {
          const requested = await CapCamera.requestPermissions({
            permissions: source === "CAMERA" ? ["camera"] : ["photos"],
          });
          const granted =
            source === "CAMERA"
              ? requested.camera === "granted"
              : requested.photos === "granted" || requested.photos === "limited";
          if (!granted) {
            toast({
              title: t("error"),
              description: L(
                language,
                source === "CAMERA" ? "Camera permission denied." : "Photo library permission denied.",
                source === "CAMERA" ? "Permiso de cámara denegado." : "Permiso de fotos denegado.",
                source === "CAMERA" ? "Permissão da câmera negada." : "Permissão das fotos negada.",
              ),
              variant: "destructive",
            });
            return;
          }
        }
      } catch (error) {
        console.error("Camera permission error", error);
      }

      let photo: any;
      try {
        photo = await CapCamera.getPhoto({
          quality: 85,
          allowEditing: false,
          resultType: "dataUrl",
          source,
          saveToGallery: false,
        });
      } catch (pickError: any) {
        const msg = String(pickError?.message || pickError || "");
        if (/cancel/i.test(msg)) return;
        if (source === "CAMERA") {
          try {
            photo = await CapCamera.getPhoto({
              quality: 85,
              allowEditing: false,
              resultType: "dataUrl",
              source: "PHOTOS",
              saveToGallery: false,
            });
          } catch {
            fileInputRef.current?.click();
            return;
          }
        } else {
          fileInputRef.current?.click();
          return;
        }
      }

      if (photo?.dataUrl) await uploadFromDataUrl(photo.dataUrl, photo.format || "jpg");
    } catch (error) {
      console.error("Photo picker error", error);
      fileInputRef.current?.click();
    } finally {
      setShowImageDialog(false);
    }
  };

  const isCameraCaptureSupported = () => {
    try {
      const input = document.createElement("input");
      input.setAttribute("type", "file");
      return "capture" in input;
    } catch {
      return false;
    }
  };

  const handleTakePhoto = () => {
    try {
      if (isNative) {
        void pickNative("CAMERA");
        return;
      }
      if (!isCameraCaptureSupported()) {
        fileInputRef.current?.click();
        return;
      }
      cameraInputRef.current?.click();
    } catch (error) {
      console.error("Take photo error", error);
      fileInputRef.current?.click();
    }
  };

  const handleUploadPhoto = () => {
    try {
      if (isNative) {
        void pickNative("PHOTOS");
        return;
      }
      fileInputRef.current?.click();
    } catch (error) {
      console.error("Upload photo error", error);
      toast({ title: t("error"), description: t("couldNotUploadPhoto"), variant: "destructive" });
    }
  };

  const handleRemovePhoto = async () => {
    if (!userId) return;
    try {
      setSavingProfile(true);
      const { error } = await supabase.from("profiles").update({ avatar_url: null }).eq("id", userId).select("id").single();
      if (error) throw error;
      setProfileImage(null);
      onProfileUpdated?.(null);
      toast({ title: t("success"), description: t("profilePhotoUpdated") });
    } catch (error: any) {
      toast({ title: t("error"), description: error?.message || t("couldNotSaveChanges"), variant: "destructive" });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSaveProfile = async () => {
    if (!userId) return;
    try {
      setSavingProfile(true);
      const nextName = profileName.replace(/\s+/g, " ").trim();
      if (nextName.length < 2 || nextName.length > 40) throw new Error(L(language, "Your display name must be between 2 and 40 characters.", "Tu nombre debe tener entre 2 y 40 caracteres.", "Seu nome deve ter entre 2 e 40 caracteres."));
      const raw = phone.trim();
      const e164 = raw ? toE164(raw, countryCode) : null;
      if (raw && !e164) throw new Error(L(language, "Enter a valid phone number with country code.", "Introduce un número de teléfono válido con código de país.", "Digite um número de telefone válido com código do país."));
      const previous = persistedPhone.current;
      const nextPhone = e164 ? { phone: e164, phone_private: phonePrivate, discoverable: phoneDiscoverable } : null;
      if (nextPhone && (!previous || Object.keys(nextPhone).some(key => nextPhone[key as keyof typeof nextPhone] !== previous[key as keyof typeof nextPhone]))) {
        const { error } = await supabase.from("user_phone_numbers")
          .upsert({ user_id: userId, ...nextPhone }, { onConflict: "user_id" }).select("user_id").single();
        if (error) throw error;
        persistedPhone.current = nextPhone;
        setPhone(e164);
      } else if (!nextPhone && previous) {
        const { error } = await supabase.from("user_phone_numbers").delete().eq("user_id", userId).select("user_id").single();
        if (error) throw error;
        persistedPhone.current = null;
      }
      const { error } = await supabase.from("profiles").update({ username: nextName }).eq("id", userId).select("id").single();
      if (error) throw error;
      setProfileName(nextName);
      toast({ title: t("success"), description: t("profileUpdated") });
    } catch (error: any) {
      toast({ title: t("error"), description: error?.message || t("couldNotSaveChanges"), variant: "destructive" });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleDeleteAccount = async () => {
    setDeleting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error(t("couldNotDeleteAccount"));
      const { data, error } = await supabase.functions.invoke("delete-account", {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      if (error) throw error;
      if (!data?.success) throw new Error(data?.error || t("couldNotDeleteAccount"));
      await supabase.auth.signOut();
      toast({ title: t("accountDeleted"), description: t("accountDataDeleted") });
      onSignOut();
    } catch (error: any) {
      toast({ title: t("error"), description: error?.message || t("couldNotDeleteAccount"), variant: "destructive" });
    } finally {
      setDeleting(false);
      setShowDeleteDialog(false);
    }
  };

  return (
    <div className="max-w-[430px] md:max-w-[680px] lg:max-w-[820px] mx-auto px-4 py-3 pb-8 space-y-3">
      <h2 className="text-2xl font-bold text-white">{t("settings")}</h2>

      {!isGuest && (
        <section className="bg-card border border-border rounded-2xl p-4 space-y-4">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setShowImageDialog(true)}
              disabled={savingProfile}
              className="relative h-20 w-20 shrink-0 rounded-full border-2 border-[#E5BB70]/40 bg-muted overflow-hidden flex items-center justify-center"
              aria-label={t("changePhoto")}
            >
              {profileImage ? (
                <img src={profileImage} alt={t("profile")} className="h-full w-full object-cover" crossOrigin="anonymous" />
              ) : (
                <UserIcon className="h-9 w-9 text-[#E5BB70]" />
              )}
            </button>
            <div className="min-w-0 flex-1">
              <p className="text-xs uppercase tracking-widest text-zinc-500">{t("profile")}</p>
              <Input
                value={profileName}
                onChange={(e) => setProfileName(e.target.value)}
                placeholder={t("name")}
                maxLength={40}
                disabled={savingProfile || !profileReady}
                className="mt-2 h-10"
              />
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-card/60 overflow-hidden">
            <button
              type="button"
              onClick={() => setPhonePanelOpen((v) => !v)}
              className="w-full p-4 flex items-center gap-3 text-left"
            >
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-card-foreground">
                  {L(language, "Phone & privacy", "Teléfono y privacidad", "Telefone e privacidade")}
                </p>
                <p className="mt-1 text-xs text-zinc-500">
                  {L(
                    language,
                    "Use your number only so approved members can find or invite you. It is never shown publicly.",
                    "Usa tu número solo para que miembros aprobados puedan encontrarte o invitarte. Nunca se muestra públicamente.",
                    "Use seu número apenas para que membros aprovados possam encontrar ou convidar você. Ele nunca é exibido publicamente."
                  )}
                </p>
              </div>
              <div className="shrink-0 text-right">
                <div className="text-xs font-semibold text-muted-foreground">
                  {phone ? L(language, "Added", "Agregado", "Adicionado") : L(language, "Not added", "No agregado", "Não adicionado")}
                </div>
                <div className="mt-1 text-[11px] text-primary dark:text-[#E5BB70]">
                  {phonePanelOpen ? L(language, "Close", "Cerrar", "Fechar") : L(language, "Manage", "Administrar", "Gerenciar")}
                </div>
              </div>
            </button>

            {phonePanelOpen && (
              <div className="border-t border-border px-4 pb-4 pt-3 space-y-3">
                <div className="flex gap-2">
                  <select
                    value={countryCode}
                    onChange={(e) => setCountryCode(e.target.value)}
                    disabled={savingProfile || !profileReady}
                    aria-label={L(language, "Country code", "Código de país", "Código do país")}
                    className="h-11 rounded-xl border border-border bg-background px-3 text-sm text-foreground"
                  >
                    {COUNTRY_CODES.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
                  </select>
                  <Input
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    inputMode="tel"
                    placeholder={L(language, "Enter phone number", "Escribe tu número", "Digite seu número")}
                    disabled={savingProfile || !profileReady}
                    className="h-11 flex-1 rounded-xl"
                  />
                </div>

                {toE164(phone, countryCode) && (
                  <p className="text-xs text-zinc-500">
                    {L(language, "Saved as", "Se guardará como", "Será salvo como")}{" "}
                    <span className="text-foreground">{toE164(phone, countryCode)}</span>
                  </p>
                )}

                <label className="flex items-center justify-between gap-3 rounded-xl bg-background/70 px-3 py-3 text-sm text-foreground">
                  <div>
                    <div className="font-medium">{L(language, "Private number", "Número privado", "Número privado")}</div>
                    <div className="mt-0.5 text-xs text-zinc-500">
                      {L(language, "Never show my number to other members.", "Nunca mostrar mi número a otros miembros.", "Nunca mostrar meu número a outros membros.")}
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={phonePrivate}
                    onChange={(e) => setPhonePrivate(e.target.checked)}
                    className="h-5 w-5 accent-[#5C061F]"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 rounded-xl bg-background/70 px-3 py-3 text-sm text-foreground">
                  <div>
                    <div className="font-medium">{L(language, "Find me by phone", "Encontrarme por teléfono", "Encontrar-me por telefone")}</div>
                    <div className="mt-0.5 text-xs text-zinc-500">
                      {L(
                        language,
                        "Approved members can use your number to find your Prayer & Fire account.",
                        "Los miembros aprobados pueden usar tu número para encontrar tu cuenta de Prayer & Fire.",
                        "Membros aprovados podem usar seu número para encontrar sua conta do Prayer & Fire."
                      )}
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={phoneDiscoverable}
                    onChange={(e) => setPhoneDiscoverable(e.target.checked)}
                    className="h-5 w-5 accent-[#5C061F]"
                  />
                </label>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="outline" onClick={handleTakePhoto} disabled={savingProfile || !profileReady} className="h-11 gap-2">
              <Camera className="h-4 w-4" />
              {t("takePhoto")}
            </Button>
            <Button type="button" variant="outline" onClick={handleUploadPhoto} disabled={savingProfile || !profileReady} className="h-11 gap-2">
              <Upload className="h-4 w-4" />
              {t("uploadPhoto")}
            </Button>
            {profileImage && (
              <Button type="button" variant="outline" onClick={handleRemovePhoto} disabled={savingProfile || !profileReady} className="h-11 gap-2 border-destructive/40 text-destructive hover:bg-destructive/10">
                <Trash2 className="h-4 w-4" />
                {L(language, "Remove Photo", "Eliminar foto", "Remover foto")}
              </Button>
            )}
            {profileLoadFailed && (
              <div role="alert" className="text-sm text-destructive">
                {L(language, "Could not load your profile.", "No se pudo cargar tu perfil.", "Não foi possível carregar seu perfil.")}
                <Button type="button" variant="link" onClick={() => setProfileLoadAttempt((value) => value + 1)}>
                  {L(language, "Try again", "Reintentar", "Tentar novamente")}
                </Button>
              </div>
            )}
            <Button type="button" onClick={handleSaveProfile} disabled={savingProfile || !profileReady} className="h-11 gap-2">
              {savingProfile ? t("saving") : t("saveChanges")}
            </Button>
          </div>
        </section>
      )}

      <div className="space-y-2">
        <button type="button" role="switch" aria-checked={isDarkMode}
          aria-label={L(language, "Dark mode", "Modo oscuro", "Modo escuro")}
          onClick={onToggleDarkMode}
          className="flex min-h-[68px] w-full items-center gap-3 rounded-xl border border-[#D3AA67]/20 bg-card px-4 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {isDarkMode ? <Moon aria-hidden="true" className="size-6 shrink-0 text-[#D3AA67]" /> : <Sun aria-hidden="true" className="size-6 shrink-0 text-primary" />}
          <span className="flex-1">
            <span className="block text-sm font-semibold text-card-foreground">{L(language, "Appearance", "Apariencia", "Aparência")}</span>
            <span className="block text-xs text-muted-foreground">{isDarkMode ? L(language, "Dark", "Oscuro", "Escuro") : L(language, "Light", "Claro", "Claro")}</span>
          </span>
        </button>
        <button onClick={setLanguage} className="w-full bg-card border border-[#D3AA67]/20 rounded-xl px-4 py-3 min-h-[68px] text-left flex items-center gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D3AA67]">
          <Languages className="w-6 h-6 shrink-0 text-[#D3AA67]" />
          <span className="flex-1"><span className="block text-sm font-semibold text-card-foreground">{t("language")}</span><span className="block text-xs text-muted-foreground uppercase">{language || "EN"}</span></span>
        </button>

        <button
          onClick={onNotificationsClick}
          className="w-full bg-card border border-[#D3AA67]/20 rounded-xl px-4 py-3 min-h-[68px] text-left flex items-center gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D3AA67]"
        >
          <Bell className="w-6 h-6 shrink-0 text-[#D3AA67]" />
          <span className="flex-1 text-sm font-semibold text-card-foreground">{t("notifications")}</span>
        </button>

        <button onClick={onLegalClick} className="w-full bg-card border border-[#D3AA67]/20 rounded-xl px-4 py-3 min-h-[68px] text-left flex items-center gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D3AA67]">
          <Scale className="w-6 h-6 shrink-0 text-[#D3AA67]" />
          <span className="flex-1 text-sm font-semibold text-card-foreground">{t("privacy")}</span>
        </button>
      </div>

      {canOpenAdmin && !isGuest && (
        <button
          onClick={onAdminClick}
          className="w-full bg-[#5C061F] border border-[#D3AA67]/35 text-[#FFE6B2] font-semibold py-3 rounded-xl text-sm"
        >
          {t("adminPanel")}
        </button>
      )}

      {!isGuest && (
        <>
          <button
            onClick={onSignOut}
            className="w-full bg-card border border-border text-card-foreground font-semibold py-2.5 rounded-xl text-sm flex items-center justify-center gap-2"
          >
            <LogOut className="w-4 h-4" />
            {t("signout")}
          </button>
          <button
            onClick={() => setShowDeleteDialog(true)}
            className="w-full bg-card border border-destructive/40 text-destructive font-semibold py-2.5 rounded-xl text-sm flex items-center justify-center gap-2"
          >
            <Trash2 className="w-4 h-4" />
            {t("deleteAccount")}
          </button>
        </>
      )}

      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-destructive">{t("deleteAccountConfirmTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("deleteAccountConfirm")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteAccount}
              disabled={deleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting ? t("deleting") : t("delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={showImageDialog} onOpenChange={setShowImageDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("choosePhotoSource")}</AlertDialogTitle>
            <AlertDialogDescription>{t("selectHowToAddPhoto")}</AlertDialogDescription>
          </AlertDialogHeader>
          <div className="grid grid-cols-2 gap-4 py-4">
            <Button type="button" variant="outline" className="h-24 flex flex-col gap-2" onClick={handleTakePhoto} disabled={savingProfile}>
              <Camera className="w-8 h-8" />
              <span>{t("takePhoto")}</span>
            </Button>
            <Button type="button" variant="outline" className="h-24 flex flex-col gap-2" onClick={handleUploadPhoto} disabled={savingProfile}>
              <Upload className="w-8 h-8" />
              <span>{t("uploadPhoto")}</span>
            </Button>
          </div>
          {profileImage && (
            <Button
              type="button"
              variant="outline"
              className="w-full h-12 border-destructive/40 text-destructive hover:bg-destructive/10 flex items-center justify-center gap-2"
              onClick={handleRemovePhoto}
              disabled={savingProfile}
            >
              <Trash2 className="w-5 h-5" />
              {L(language, "Remove Photo", "Eliminar foto", "Remover foto")}
            </Button>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={savingProfile}>{t("cancel")}</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" onChange={handleFileSelect} className="hidden" />
      <input ref={fileInputRef} type="file" accept="image/*" onChange={handleFileSelect} className="hidden" />
    </div>
  );
}

function L(lang: string, en: string, es: string, pt: string) {
  return lang === "es" ? es : lang === "pt" ? pt : en;
}
