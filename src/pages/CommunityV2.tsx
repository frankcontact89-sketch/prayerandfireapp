import { normalizeCommunitySearch } from "@/components/community/communitySearch";
import { coalesceRefresh } from "@/components/community/coalesceRefresh";
import LivePrayerPreview from "@/components/community/LivePrayerPreview";
import { previewParticipants, type PreviewParticipant } from "@/components/community/prayerPresencePreview";
import { createConversationMemory } from "@/components/community/conversationMemory";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import React,{useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState}from"react";
import { useLocation, useNavigate } from "react-router-dom";
import{ArrowLeft,Ban,Bell,BellOff,Camera,Check,CheckCheck,Clock,Copy,FileText,Flag,Flame,ChevronRight,CornerUpLeft,Info,Link2,LogOut,Mic,MoreHorizontal,Paperclip,Phone,Pin,PinOff,Plus,Search,Send,Settings,ShieldCheck,Star,Trash2,UserPlus,Users,X}from"lucide-react";
import{supabase}from"@/integrations/supabase/client";
import { useBrandLogo } from "@/hooks/useBrandLogo";
import CreateGroupModal,{type CreatedGroup}from"@/components/community/CreateGroupModal";
import DirectMessages from "@/components/community/DirectMessages";
import { Capacitor } from "@capacitor/core";
import { Share } from "@capacitor/share";
import { useContactSearch } from "@/components/community/contactSearch";
import AccessGate from"@/components/community/AccessGate";
import CommunityAdminPanel from"@/components/community/CommunityAdminPanel";
import MembersModal from"@/components/community/MembersModal";
import AudioBubble from"@/components/community/AudioBubble";
import VoiceRecorder,{type VoiceSendOutcome} from"@/components/community/VoiceRecorder";
import { toast as communityToast } from "sonner";
import { GENERAL_PRAYER_ROOM_ID, GENERAL_PRAYER_ROOM_NAME } from "@/components/community/generalPrayerRoom";
import { usePrayerCall } from "@/components/community/usePrayerCall";
import ReactionEmojiPicker from"@/components/community/ReactionEmojiPicker";
import ImageViewer from"@/components/community/ImageViewer";
import ChatAppearanceModal,{readChatPrefs,wallpaperCss,type ChatPrefs}from"@/components/community/ChatAppearanceModal";
import { useAppLanguage } from "@/lib/app-language";
import{dict}from"@/components/community/i18n";
import{isBlockedContent}from"@/lib/content-filter";
import SafetyRulesModal from"@/components/community/SafetyRulesModal";
import PushToggle from"@/components/community/PushToggle";
import{ackDelivered,pushPreferred,resumePush,takeDirectPushOpen,takePushOpen}from"@/lib/push";



type GroupPreview={own:boolean; name?:string; body?:string; media:boolean};
type Group=CreatedGroup&{preview?:GroupPreview;stamp?:string;role?:string;createdBy?:string;muted?:boolean;mutedUntil?:string|null;archived?:boolean;favorite?:boolean;memberCount?:number;description?:string};
type DirectThread={id:string;username:string|null;avatar_url:string|null;body:string;created_at:string;unread:number};
// Process memory only: no message bodies, expiring media links or cached permissions.
let inboxCache:{uid:string;stamp:number;groups:Group[];direct:DirectThread[]}|null=null;
const inboxTtl=30_000;
type DiscoverGroup={id:string;name:string;description?:string|null;avatar?:string;memberCount:number};
type Msg={id:string;sender_id:string;body?:string|null;media_url?:string|null;media_type?:string|null;created_at:string;deleted_at?:string|null;starred?:boolean;reply_to?:string|null;pinned_at?:string|null;mine?:boolean;url?:string};
type ChatMediaScope={
 uid:string; groupId:string; visible:Map<string,string>;
 links:Map<string,{url:string;freshUntil:number}>; pending:Set<string>;
};
type GroupMember={id:string;name:string;role?:string;avatar?:string|null};
type ReadReceipt={user_id:string;read_at:string};
type DeliveryReceipt={user_id:string;delivered_at:string};
type PlayReceipt={user_id:string;played_at:string};

type Sender={name:string;avatar?:string|null};
const db:any=supabase;
const EMOJIS=["👍","❤️","😂","😮","😢","🙏","🔥"];
type Rx={user_id:string;emoji:string};

export default function CommunityV2(){
 const location=useLocation();
 const navigate=useNavigate();
 const openedFromNativePush=location.state?.fromNativePush===true;
 const brandLogo = useBrandLogo();
 const {language:lang}=useAppLanguage();
 const t=dict[lang];
 const emojiTitle=lang==="es"?"Elige una reacción":lang==="pt"?"Escolha uma reação":"Choose a reaction";
 const forwardLabel=lang==="es"?"Enviar / Reenviar":lang==="pt"?"Enviar / Encaminhar":"Send / Forward";
 const copyLabel=lang==="es"?"Copiar":lang==="pt"?"Copiar":"Copy";
 const copiedLabel=lang==="es"?"Copiado":lang==="pt"?"Copiado":"Copied";
 const mediaSectionLabel=lang==="es"?"Multimedia, enlaces y documentos":lang==="pt"?"Mídia, links e documentos":"Media, links and docs";
 const replyPreview=(m:Msg)=>m.body?.trim()||(
  m.media_type==="audio"?L("Voice message","Mensaje de voz","Mensagem de voz"):
  m.media_type==="image"?L("Photo","Foto","Foto"):
  m.media_type==="video"?L("Video","Vídeo","Vídeo"):
  m.media_type==="document"?L("Document","Documento","Documento"):t.media
 );
 const searchMessagesLabel=lang==="es"?"Buscar mensajes":lang==="pt"?"Buscar mensagens":"Search messages";
 const todayLabel=lang==="es"?"Hoy":lang==="pt"?"Hoje":"Today";
 const yesterdayLabel=lang==="es"?"Ayer":lang==="pt"?"Ontem":"Yesterday";
 const sharedLabel=lang==="es"?"Listo para enviar":lang==="pt"?"Pronto para enviar":"Ready to send";
 const savedLabel=lang==="es"?"Cambios guardados":lang==="pt"?"Alterações salvas":"Changes saved";
 const photoUpdatedLabel=lang==="es"?"Foto actualizada":lang==="pt"?"Foto atualizada":"Photo updated";
 const actionFailedLabel=lang==="es"?"No se pudo completar la acción":lang==="pt"?"Não foi possível concluir a ação":"Could not complete the action";
 const ownerLeaveBlockedLabel=lang==="es"?"El propietario del grupo no puede salir. Transfiere la propiedad o elimina el grupo.":lang==="pt"?"O proprietário do grupo não pode sair. Transfira a propriedade ou exclua o grupo.":"The group owner cannot leave. Transfer ownership or delete the group.";
 const leaveConfirmBody=lang==="es"?"¿Seguro que quieres salir de este grupo?":lang==="pt"?"Tem certeza de que deseja sair deste grupo?":"Are you sure you want to leave this group?";
 const archivedLabel=lang==="es"?"Archivados":lang==="pt"?"Arquivados":"Archived";
 const activeLabel=lang==="es"?"Activos":lang==="pt"?"Ativos":"Active";
 const unarchiveLabel=lang==="es"?"Desarchivar":lang==="pt"?"Desarquivar":"Unarchive";
 const L=(en:string,es:string,pt:string)=>lang==="es"?es:lang==="pt"?pt:en;
 const inviteLinkLabel=L("Invite link","Enlace de invitación","Link de convite");
 const inviteLinkReadyLabel=L("Invite link ready to share","Enlace de invitación listo para compartir","Link de convite pronto para compartilhar");
 const inviteLinkCopiedLabel=L("Invite link copied","Enlace copiado","Link copiado");
 const inviteJoinedLabel=L("You joined the group","Te uniste al grupo","Você entrou no grupo");
 const inviteAlreadyLabel=L("You are already in this group","Ya estás en este grupo","Você já está neste grupo");
 const inviteInvalidLabel=L("This invite link is no longer valid","Este enlace ya no es válido","Este link não é mais válido");
 const inviteNotApprovedLabel=L("Request community access first","Primero solicita acceso a la comunidad","Solicite acesso à comunidade primeiro");
 const pinLabel=L("Pin message","Fijar mensaje","Fixar mensagem");
 const starLabel=L("Star message","Destacar mensaje","Destacar mensagem");
 const unstarLabel=L("Unstar message","Quitar destacado","Remover destaque");
 const starredToast=L("Message starred","Mensaje destacado","Mensagem destacada");
 const unstarredToast=L("Star removed","Destacado quitado","Destaque removido");
 const starErrorToast=L("We could not update the star. Try again.","No pudimos actualizar el destacado. Inténtalo de nuevo.","Não foi possível atualizar o destaque. Tente novamente.");
 const unpinLabel=L("Unpin message","Quitar fijado","Desafixar mensagem");
 const pinnedLabel=L("Pinned","Fijado","Fixado");
 const pinnedDoneLabel=L("Message pinned","Mensaje fijado","Mensagem fixada");
 const unpinnedDoneLabel=L("Message unpinned","Mensaje desfijado","Mensagem desafixada");
 const muteForLabel=L("Mute notifications","Silenciar notificaciones","Silenciar notificações");
 const mute8hLabel=L("8 hours","8 horas","8 horas");
 const mute1wLabel=L("1 week","1 semana","1 semana");
 const muteAlwaysLabel=L("Always","Siempre","Sempre");
 const mutedUntilLabel=L("Muted until","Silenciado hasta","Silenciado até");
 const typingLabel=L("is typing…","está escribiendo…","está digitando…");
 const typingManyLabel=L("are typing…","están escribiendo…","estão digitando…");
 const messageInfoLabel=L("Message info","Información del mensaje","Informações da mensagem");
 const readByLabel=L("Read by","Leído por","Lido por");
 const sentLabel=L("Sent","Enviado","Enviado");
 const playedByLabel=L("Played","Reproducido","Reproduzido");
 const deliveredToLabel=L("Delivered","Entregado","Entregue");
 const noOtherRecipientsLabel=L("No other recipients in this group","No hay otros destinatarios en este grupo","Não há outros destinatários neste grupo");
 const audioPositionLabel=L("Audio position","Posición del audio","Posição do áudio");
 const playAudioLabel=L("Play audio","Reproducir audio","Reproduzir áudio");
 const pauseAudioLabel=L("Pause audio","Pausar audio","Pausar áudio");
 const pushSettingsLabel=L("Notifications","Notificaciones","Notificações");
 const locale=lang==="es"?"es-ES":lang==="pt"?"pt-BR":"en-US";
 const memberCountLabel=(n:number)=>n===1?L("1 member","1 miembro","1 membro"):L(`${n} members`,`${n} miembros`,`${n} membros`);

 const[me,setMe]=useState<any>(null);
 const[access,setAccess]=useState<"loading"|"none"|"pending"|"rejected"|"approved">("loading");
 const[staffRole,setStaffRole]=useState<"owner"|"admin"|null>(null);
 const[canCreate,setCanCreate]=useState(false);
 const[requesting,setRequesting]=useState(false);
 const[panel,setPanel]=useState(false);

 const[membersModal,setMembersModal]=useState<null|"add"|"admins"|"members">(null);
 const { activeRoomId, connectedRoomId, openCall, setMinimizedCallHost, channelClosed: voiceChannelClosed } = usePrayerCall();
 const [generalCallPrompt, setGeneralCallPrompt] = useState(false);
 const [generalInviteMode, setGeneralInviteMode] = useState<"none" | "groups" | "global">("none");
 const [generalInviteGroups, setGeneralInviteGroups] = useState<string[]>([]);
 const [groupCallPrompt, setGroupCallPrompt] = useState(false);
 const [prayerInvitees, setPrayerInvitees] = useState<string[]>([]);
 const [newConversation, setNewConversation] = useState(false);
 const [contactQuery, setContactQuery] = useState("");
 const [directPeer, setDirectPeer] = useState<{id:string;name:string}>();
 const [directThreads, setDirectThreads] = useState<DirectThread[]>([]);
 const [directListError, setDirectListError] = useState(false);
 const { people: contacts, loading: contactsLoading, failed: contactsFailed } = useContactSearch(contactQuery, newConversation);
 const [communityMenu, setCommunityMenu] = useState(false);
 const [discoverOpen, setDiscoverOpen] = useState(false);
 const [refreshingChats, setRefreshingChats] = useState(false);
 const refreshTouch = useRef<{x:number;y:number}|null>(null);
 const refreshBusy = useRef(false);
 const [livePrayerIds, setLivePrayerIds] = useState<string[]>([]);
 const [livePrayerProfiles, setLivePrayerProfiles] = useState<{ id: string; avatar_url: string | null; username: string | null }[]>([]);
 const [groupPrayerActivity, setGroupPrayerActivity] = useState<Record<string, PreviewParticipant[]>>({});
 const [liveRooms, setLiveRooms] = useState<Record<string, number>>({});
 const[groups,setGroups]=useState<Group[]>([]),[selected,setSelected]=useState<Group|null>(null),[msgs,setMsgs]=useState<Msg[]>([]),[senders,setSenders]=useState<Record<string,Sender>>({}),[q,setQ]=useState(""),[filter,setFilter]=useState<"all"|"unread"|"favorites"|"groups">("all"),[create,setCreate]=useState(false),[info,setInfo]=useState(false),[rec,setRec]=useState(false),[edit,setEdit]=useState(false),[name,setName]=useState(""),[desc,setDesc]=useState(""),[confirmDel,setConfirmDel]=useState<Msg|null>(null),[menu,setMenu]=useState<Msg|null>(null),[replyTo,setReplyTo]=useState<Msg|null>(null),[reactions,setReactions]=useState<Record<string,Rx[]>>({}),[reactBar,setReactBar]=useState<Msg|null>(null),[emojiPicker,setEmojiPicker]=useState<Msg|null>(null),[rxDetail,setRxDetail]=useState<Msg|null>(null),[starredIds,setStarredIds]=useState<Set<string>>(new Set()),[flash,setFlash]=useState("");
 const[chatSearch,setChatSearch]=useState(false),[csq,setCsq]=useState(""),[mediaOpen,setMediaOpen]=useState(false),[imageViewer,setImageViewer]=useState<{url:string;title?:string}|null>(null),[readCounts,setReadCounts]=useState<Record<string,number>>({}),[deliveredCounts,setDeliveredCounts]=useState<Record<string,number>>({});
 const[pushSheet,setPushSheet]=useState(false);
 const[sending,setSending]=useState(false);
 const sendingRef=useRef(false);
 // A message confirmation must not clear a composer from another conversation.
 const groupRefreshRef=useRef<{uid:string; id:string; refresh:()=>void}|null>(null);
 const selectedGroupIdRef=useRef<string|null>(null);
 selectedGroupIdRef.current=selected?.id??null;
 const[chatAppearanceOpen,setChatAppearanceOpen]=useState(false);
 const[chatPrefs,setChatPrefs]=useState<ChatPrefs>({wallpaper:"default",bubble:"#5C061F"});
 const [incomingGroupInvite,setIncomingGroupInvite]=useState<string|null>(null);
 const [acceptingGroupInvite,setAcceptingGroupInvite]=useState(false);
 const [freshMembership, setFreshMembership]=useState<{uid:string;ids:string[]}|null>(null);
 const [pendingDeepLink, setPendingDeepLink] = useState<{groupId:string;messageId?:string;call?:boolean;owner?:string}|null>(null);

 const inboxUid=useRef<string|null>(null);
 // Composer text is local memory, scoped to exactly one account and group.
 const[groupDrafts,setGroupDrafts]=useState<Record<string,string>>({});
 const draftOwner:string|undefined=me?.id;
 const draftKey=draftOwner&&selected?.id?`${draftOwner}:${selected.id}`:null;
 const draft=draftKey?groupDrafts[draftKey]??"":"";
 const setDraft=(next:React.SetStateAction<string>)=>{
  if(!draftKey||inboxUid.current!==draftOwner)return;
  setGroupDrafts(previous=>{
   if(inboxUid.current!==draftOwner)return previous;
   const value=typeof next==="function"?next(previous[draftKey]??""):next;
   if((previous[draftKey]??"")===value)return previous;
   const updated={...previous};
   if(value)updated[draftKey]=value;else delete updated[draftKey];
   return updated;
  });
 };

 const groupFetchSeq=useRef(0),directFetchSeq=useRef(0);
 const[listLoading,setListLoading]=useState(true),[listError,setListError]=useState(false);
 const[discoverList,setDiscoverList]=useState<DiscoverGroup[]>([]),[discoverLoading,setDiscoverLoading]=useState(false),[noAccessGroup,setNoAccessGroup]=useState<DiscoverGroup|null>(null),[confirmDelGroup,setConfirmDelGroup]=useState(false),[confirmLeave,setConfirmLeave]=useState(false),[showArchived,setShowArchived]=useState(false);
 const file=useRef<HTMLInputElement>(null),photo=useRef<HTMLInputElement>(null),end=useRef<HTMLDivElement>(null);
 const press=useRef<number|null>(null);
 const swipe=useRef<{id:string;x:number;y:number;pointerId:number;locked:boolean;offset:number}|null>(null);
 const suppressSwipeClick=useRef<string|null>(null);
 const[reactionPlacement,setReactionPlacement]=useState({toolbarBelow:false,actionsAbove:false});
 const placeReactionMenu=(element:HTMLElement)=>{
  const bounds=element.getBoundingClientRect();
  // Keep the toolbar and action list on opposite sides of the selected bubble.
  // Otherwise short messages near a screen edge can make both menus overlap.
  const viewport=window.visualViewport;
  const visibleTop=viewport?.offsetTop??0;
  const visibleBottom=visibleTop+(viewport?.height??window.innerHeight);
  // Prefer reactions above the bubble, actions below. For messages close to
  // the top, put reactions below and actions above only when there is room.
  const toolbarBelow=bounds.top-visibleTop<76;
  const actionsAbove=!toolbarBelow&&visibleBottom-bounds.bottom<175&&bounds.top-visibleTop>285;
  setReactionPlacement({toolbarBelow,actionsAbove});
 };
 const visibleMessageIds=useRef<string[]>([]);
 const groupMemory=useRef(createConversationMemory<Msg>());
 const[swipeVisual,setSwipeVisual]=useState<{id:string;offset:number}|null>(null);
 const msgRefs=useRef<Record<string,HTMLDivElement|null>>({});
 const typingChannel=useRef<any>(null),lastTypingSent=useRef(0);
 const[members,setMembers]=useState<GroupMember[]>([]);
 const[typing,setTyping]=useState<Record<string,{name:string;at:number}>>({});
 const[muteSheet,setMuteSheet]=useState(false);
 const[issuedInvite,setIssuedInvite]=useState<{uid:string,groupId:string,url:string}|null>(null),[inviteBusy,setInviteBusy]=useState(false);
 const inviteOperation=useRef<object|null>(null);
 const [inviteQr,setInviteQr]=useState<{url:string,image:string}|null>(null);
 const [revokeInviteFor,setRevokeInviteFor]=useState<string|null>(null);
 const inviteLink=issuedInvite?.uid===me?.id&&issuedInvite?.groupId===selected?.id?issuedInvite?.url??null:null;
 const openInviteQr=async(url:string)=>{
  try{
   const {default:qr}=await import("qrcode");
   const image=await qr.toDataURL(url,{width:260,margin:4,errorCorrectionLevel:"M"});
   setInviteQr({url,image});
  }catch{toast(actionFailedLabel)}
 };
 const[mentionQuery,setMentionQuery]=useState<string|null>(null);
 const[highlightMsg,setHighlightMsg]=useState<string|null>(null);
 const[blocks,setBlocks]=useState<string[]>([]),[reportFor,setReportFor]=useState<Msg|null>(null),[reportReason,setReportReason]=useState("harassment"),[reportNote,setReportNote]=useState(""),[blockFor,setBlockFor]=useState<Msg|null>(null),[busyMod,setBusyMod]=useState(false);
 const[safety,setSafety]=useState(false);
 const[messageInfo,setMessageInfo]=useState<Msg|null>(null),[messageInfoReads,setMessageInfoReads]=useState<ReadReceipt[]>([]),[messageInfoPlays,setMessageInfoPlays]=useState<PlayReceipt[]>([]),[messageInfoDeliveries,setMessageInfoDeliveries]=useState<DeliveryReceipt[]>([]),[messageInfoMembers,setMessageInfoMembers]=useState<GroupMember[]>([]),[messageInfoBusy,setMessageInfoBusy]=useState(false);
 const REASONS:[string,string][]=[["harassment",t.reasonHarassment],["hate",t.reasonHate],["sexual",t.reasonSexual],["violence",t.reasonViolence],["spam",t.reasonSpam],["privacy",t.reasonPrivacy],["other",t.reasonOther]];

 const goBack=()=>{if(window.history.length>1)window.history.back();else window.location.assign("/")};
 const isStaff=!!staffRole;
 const isOwner=staffRole==="owner";
 const canManageGroup=(g:Group|null)=>!!g&&(isOwner||g.role==="owner"||g.role==="admin"||(!!me&&g.createdBy===me.id));
 const canDeleteGroup=(g:Group|null)=>!!g&&(isOwner||(!!me&&g.createdBy===me.id)||g.role==="owner");

 const signed=async(path?:string|null)=>{if(!path)return undefined;const{data}=await supabase.storage.from("community-media").createSignedUrl(path,3600);return data?.signedUrl};

 const loadAccess=useCallback(async(uid:string)=>{
  // Any authenticated account may participate; admin privileges remain restricted.
  const [{data:adm},{data:allowed}]=await Promise.all([
   db.from("community_admins").select("role,can_create_groups").eq("user_id",uid).maybeSingle(),
   supabase.rpc("community_can_create_group"),
  ]);
  if(inboxUid.current!==uid)return false;
  setStaffRole(adm?(adm.role==="owner"?"owner":"admin"):null);
  setCanCreate(allowed === true);
  setAccess("approved");
  return true;
 },[]);

 const groupSubtitle=(group:Group)=>{
  const preview=group.preview;
  const text=preview?.body||(preview?.media?t.media:"");
  if(text&&preview)return `${preview.own?t.you:preview.name||t.member}: ${text}`;
  return group.description||(group.memberCount===undefined?"":`${group.memberCount} ${group.memberCount===1?t.member:t.members}`);
 };

 const loadGroups=useCallback(async(uid:string)=>{
  if(inboxUid.current!==uid)return;
  const seq=++groupFetchSeq.current;
  const current=()=>inboxUid.current===uid&&groupFetchSeq.current===seq;
  setListError(false);
  const{data:m,error:me1}=await db.from("community_group_members").select("group_id,role,muted,archived,favorite,muted_until").eq("user_id",uid);
  if(!current())return;
  if(me1){setFreshMembership(null);setListError(true);setListLoading(false);return}
  const ids=(m||[]).map((x:any)=>x.group_id);
  setFreshMembership({uid,ids});
  setSelected(open=>open&&!ids.includes(open.id)?null:open);
  if(!ids.length){setGroups([]);setListLoading(false);return}
  const{data:g,error:ge}=await db.from("community_groups").select("id,name,description,avatar_url,updated_at,created_by").in("id",ids).order("updated_at",{ascending:false});
  if(!current())return;
  if(ge){setListError(true);setListLoading(false);return}
  const mm=new Map((m||[]).map((x:any)=>[x.group_id,x]));
  // Show the chat list immediately. Unread counts, member counts and signed avatars hydrate below.
  const quickRows=(g||[]).map((x:any)=>{
   const z:any=mm.get(x.id)||{};
   return{id:x.id,name:x.name,subtitle:x.description||"",description:x.description||"",stamp:x.updated_at,unread:0,lastTime:new Date(x.updated_at).toLocaleTimeString([],{hour:"numeric",minute:"2-digit"}),avatar:undefined,createdBy:x.created_by,role:z.role,muted:z.muted,mutedUntil:z.muted_until||null,archived:z.archived,favorite:z.favorite,memberCount:0};
  });
  setGroups(previous=>{
   const previousById=new Map(previous.map(g=>[g.id,g]));
   return quickRows.map(row=>{
    const old=previousById.get(row.id);
    return old?{...row,avatar:old.avatar,preview:old.preview,memberCount:old.memberCount,unread:old.unread,stamp:old.stamp,lastTime:old.lastTime}:row;
   });
  });setListLoading(false);
  // One summary row per group; never pull message/read history over the network
  // once the independent Prayer & Fire database exposes the new read-only RPC.
  const summary=await db.rpc("community_group_inbox_summaries");
  if(!current())return;
  if(!summary.error && Array.isArray(summary.data)){
   const byGroup=new Map<string,any>(summary.data.map((row:any)=>[row.group_id,row]));
   const rows=await Promise.all(quickRows.map(async(row:Group)=>{
    const details=byGroup.get(row.id);
    if(!details)return row;
    const source=(g||[]).find((group:any)=>group.id===row.id);
    const stamp=details.last_created_at||row.stamp;
    const count=Number(details.member_count);
    const preview={own:details.last_sender_id===uid,name:details.last_sender_name,body:details.last_body,media:!!details.last_media_type};
    return {...row,stamp,preview,
     lastTime:stamp?new Date(stamp).toLocaleTimeString([],{hour:"numeric",minute:"2-digit"}):row.lastTime,
     unread:Number(details.unread_count),memberCount:count,avatar:source?.avatar_url?await signed(source.avatar_url):undefined};
   }));
   if(current())setGroups(rows);
   return;
  }
  if(summary.error&&!["PGRST202","42883"].includes(summary.error.code)){setListError(true);return;}
  // Compatibility with the existing deployment until its migration is verified.
  // Hydrate real unread counts and previews without blocking the Community screen.
  const{data:allMsgs}=await db.from("community_messages").select("id,group_id,sender_id,body,media_type,created_at,deleted_at").in("group_id",ids).is("deleted_at",null).order("created_at");
  if(!current())return;
  const otherIds=(allMsgs||[]).filter((x:any)=>x.sender_id!==uid).map((x:any)=>x.id);
  let readSet=new Set<string>();
  if(otherIds.length){
   const{data:rd}=await db.from("community_message_reads").select("message_id").eq("user_id",uid).in("message_id",otherIds);
   readSet=new Set((rd||[]).map((r:any)=>r.message_id));
  }
  const unreadBy:Record<string,number>={};const lastBy:Record<string,any>={};
  (allMsgs||[]).forEach((x:any)=>{
   lastBy[x.group_id]=x;
   if(x.sender_id!==uid&&!readSet.has(x.id))unreadBy[x.group_id]=(unreadBy[x.group_id]||0)+1;
  });
  const lastSenderIds=Array.from(new Set(Object.values(lastBy).map((x:any)=>x?.sender_id).filter((id:any)=>id&&id!==uid)));
  let lastSenderNames=new Map<string,string>();
  if(lastSenderIds.length){
   const{data:lastProfiles}=await db.from("profiles").select("id,username").in("id",lastSenderIds);
   lastSenderNames=new Map((lastProfiles||[]).map((p:any)=>[p.id,p.username]));
  }
  if(!current())return;
  const rows=await Promise.all((g||[]).map(async(x:any)=>{
   const z:any=mm.get(x.id)||{};
   const{count}=await db.from("community_group_members").select("*",{count:"exact",head:true}).eq("group_id",x.id);
   const last=lastBy[x.id];
   const preview=last?{own:last.sender_id===uid,name:lastSenderNames.get(last.sender_id),body:last.body,media:!!last.media_type}:undefined;
   const stamp=last?last.created_at:x.updated_at;
   return{id:x.id,name:x.name,subtitle:x.description||"",preview,description:x.description||"",stamp,unread:unreadBy[x.id]||0,lastTime:new Date(stamp).toLocaleTimeString([],{hour:"numeric",minute:"2-digit"}),avatar:x.avatar_url?await signed(x.avatar_url):undefined,createdBy:x.created_by,role:z.role,muted:z.muted,mutedUntil:z.muted_until||null,archived:z.archived,favorite:z.favorite,memberCount:count||0};
  }));
  if(current()){setGroups(rows);setListLoading(false)}
 },[]);


 const loadDiscover=useCallback(async()=>{
  setDiscoverLoading(true);
  const{data,error}=await db.from("community_groups").select("id,name,description,avatar_url").order("updated_at",{ascending:false});
  if(error){setDiscoverList([]);setDiscoverLoading(false);return}
  const rows=await Promise.all((data||[]).map(async(x:any)=>({id:x.id,name:x.name,description:x.description,avatar:x.avatar_url?await signed(x.avatar_url):undefined,memberCount:0})));
  setDiscoverList(rows);setDiscoverLoading(false);
 },[]);

 const loadSenders=useCallback(async(ids:string[])=>{
  if(!ids.length)return;
  const{data}=await db.from("profiles").select("id,username,avatar_url").in("id",ids);
  setSenders(prev=>{const next={...prev};(data||[]).forEach((p:any)=>{next[p.id]={name:p.username||"Member",avatar:p.avatar_url}});return next});
 },[]);

 const reactionRequestSeq=useRef(0);
 const loadReactions=useCallback(async(ids:string[])=>{
  const seq=++reactionRequestSeq.current;
  if(!ids.length){setReactions({});return;}
  const{data:rx,error}=await db.from("community_reactions").select("message_id,user_id,emoji").in("message_id",ids);
  if(seq!==reactionRequestSeq.current||error)return;
  const visible=new Set(ids);
  const map:Record<string,Rx[]>={};
  (rx||[]).forEach((r:any)=>{if(!visible.has(r.message_id))return;(map[r.message_id]=map[r.message_id]||[]).push({user_id:r.user_id,emoji:r.emoji})});
  setReactions(map);
  loadSenders(Array.from(new Set((rx||[]).map((r:any)=>r.user_id))));
 },[loadSenders]);
 const messageLoadSeq=useRef(0);
 const chatMedia=useRef<ChatMediaScope|null>(null);
 const loadMsgs=useCallback(async(id:string,uid?:string)=>{
  if(!uid||inboxUid.current!==uid)return;
  const request=++messageLoadSeq.current;
  const epoch=groupMemory.current.epoch();
  const{data,error}=await db.from("community_messages").select("id,sender_id,body,media_url,media_type,created_at,deleted_at,starred,reply_to,pinned_at").eq("group_id",id).order("created_at");
  if(request!==messageLoadSeq.current||inboxUid.current!==uid||epoch!==groupMemory.current.epoch())return;
  if(error?.code==="42501"){
   const scope=chatMedia.current;
   if(scope?.groupId===id&&scope.uid===uid){scope.visible.clear();scope.links.clear();}
   groupMemory.current.clear();setMsgs([]);return;
  }
  if(error){toast(L("Could not load messages. Please try again.","No se pudieron cargar los mensajes. Inténtalo de nuevo.","Não foi possível carregar as mensagens. Tente novamente."));return;}
  // Keep signed URLs only in the active chat, never in conversation history memory.
  const rows:Msg[]=(data||[]).map((x:Msg)=>({...x,mine:x.sender_id===uid,url:undefined}));
  groupMemory.current.write(uid,id,rows.slice(-100),epoch);
  let media=chatMedia.current;
  if(media?.uid!==uid||media.groupId!==id){
   media={uid,groupId:id,visible:new Map(),links:new Map(),pending:new Set()};
   chatMedia.current=media;
  }
  const scope=media;
  scope.visible=new Map(rows.flatMap(row=>row.media_url&&!row.deleted_at?[[row.id,row.media_url]]:[]));
  const visiblePaths=new Set(scope.visible.values());
  for(const path of scope.links.keys())if(!visiblePaths.has(path))scope.links.delete(path);
  setMsgs(rows.map(row=>{
   const path=scope.visible.get(row.id);
   return path?{...row,url:scope.links.get(path)?.url}:row;
  }));
  const now=Date.now();
  for(const path of visiblePaths){
   if((scope.links.get(path)?.freshUntil??0)>now||scope.pending.has(path))continue;
   scope.pending.add(path);
   // Each file can finish independently; an unrelated slow signer cannot stall playback or images.
   void signed(path).then(url=>{
    if(!url||chatMedia.current!==scope||inboxUid.current!==uid||epoch!==groupMemory.current.epoch())return;
    const currentIds=new Set([...scope.visible].filter(([,mediaPath])=>mediaPath===path).map(([messageId])=>messageId));
    if(!currentIds.size)return;
    scope.links.set(path,{url,freshUntil:now+55*60*1000});
    setMsgs(cur=>cur.map(message=>!message.deleted_at&&message.media_url===path&&currentIds.has(message.id)?{...message,url}:message));
   }).catch(()=>{/* keep existing attachment views on a failed renewal */}).finally(()=>scope.pending.delete(path));
  }
  loadSenders(Array.from(new Set(rows.map((r:any)=>r.sender_id))));
  const ids=rows.map((r:any)=>r.id);
  if(ids.length)await loadReactions(ids);else setReactions({});
  if(ids.length){
   const{data:st}=await db.from("community_message_stars").select("message_id").in("message_id",ids);
   if(request!==messageLoadSeq.current)return;
   setStarredIds(new Set((st||[]).map((r:any)=>r.message_id)));
  }else setStarredIds(new Set());
  const myId=uid||me?.id;
  if(ids.length&&myId){
   const fromOthers=rows.filter((r:any)=>r.sender_id!==myId&&!r.deleted_at).map((r:any)=>r.id);
   // Real device acknowledgement: these messages actually reached this device.
   if(fromOthers.length)await ackDelivered(fromOthers);
   if(request!==messageLoadSeq.current)return;
   const unreadOthers=fromOthers.map((id:string)=>({message_id:id,user_id:myId}));
   if(unreadOthers.length)await db.from("community_message_reads").upsert(unreadOthers,{onConflict:"message_id,user_id",ignoreDuplicates:true});
   if(request!==messageLoadSeq.current)return;
   const mineIds=rows.filter((r:any)=>r.sender_id===myId).map((r:any)=>r.id);
   if(mineIds.length){
    const{data:rd}=await db.from("community_message_reads").select("message_id,user_id").in("message_id",mineIds);
    if(request!==messageLoadSeq.current)return;
    const counts:Record<string,number>={};(rd||[]).forEach((r:any)=>{if(r.user_id!==myId)counts[r.message_id]=(counts[r.message_id]||0)+1});
    setReadCounts(counts);
    const{data:dd}=await db.from("community_message_deliveries").select("message_id,user_id").in("message_id",mineIds);
    if(request!==messageLoadSeq.current)return;
    const dc:Record<string,number>={};(dd||[]).forEach((r:any)=>{if(r.user_id!==myId)dc[r.message_id]=(dc[r.message_id]||0)+1});
    setDeliveredCounts(dc);
   }else{setReadCounts({});setDeliveredCounts({})}
  }

  setTimeout(()=>{if(request===messageLoadSeq.current)end.current?.scrollIntoView({behavior:"smooth"})},30);
 },[me?.id,loadSenders,loadReactions]);

 const [sessionCheckFailed,setSessionCheckFailed]=useState(false);
 const [sessionCheckAttempt,setSessionCheckAttempt]=useState(0);
 useEffect(()=>{
  let alive=true;
  let authEpoch=0;
  const bootstrap=async()=>{
   const request=++authEpoch;
   const current=()=>alive&&request===authEpoch;
   const{data:{user},error}=await supabase.auth.getUser();
   if(!current())return;
   if(error&&error.name!=="AuthSessionMissingError"&&error.status!==401&&error.status!==403){
    setSessionCheckFailed(true);
    return;
   }
   setSessionCheckFailed(false);
   if(!user){inboxCache=null;setAccess("none");return}
   inboxUid.current=user.id;
   const cached=inboxCache;
   if(cached?.uid===user.id&&Date.now()-cached.stamp<inboxTtl){
    setGroups(cached.groups);setDirectThreads(cached.direct);setListLoading(false);
   }else{inboxCache=null;setGroups([]);setDirectThreads([]);setListLoading(true)}
   setMe({id:user.id,name:user.email?.split("@")[0]||""});
   // Any authenticated member can view their own RLS-protected conversations.
   // Administrative actions stay denied until fresh authorization arrives.
   setAccess("approved");
   void loadGroups(user.id);
   void loadAccess(user.id);
   const[{data:p},{data:bl}]=await Promise.all([
    db.from("profiles").select("username,avatar_url").eq("id",user.id).maybeSingle(),
    db.from("community_blocks").select("blocked_id").eq("blocker_id",user.id),
   ]);
   if(!current()||inboxUid.current!==user.id)return;
   setMe({id:user.id,name:p?.username||user.email?.split("@")[0]||"",avatar:p?.avatar_url});
   setBlocks((bl||[]).map((row:any)=>row.blocked_id));
  };
  let authRestart: ReturnType<typeof setTimeout> | undefined;
  const {data:{subscription}}=supabase.auth.onAuthStateChange((event,session)=>{
   const uid=session?.user.id;
   if(event!=="SIGNED_OUT"&&!(uid&&uid!==inboxUid.current&&(inboxUid.current||event==="SIGNED_IN")))return;
   authEpoch+=1;inboxUid.current=null;inboxCache=null;groupMemory.current.clear();
   setGroupDrafts({});
   groupFetchSeq.current+=1;directFetchSeq.current+=1;messageLoadSeq.current+=1;
   setMe(null);setGroups([]);setDirectThreads([]);setSelected(null);setDirectPeer(undefined);setMsgs([]);
   setFreshMembership(null);setPendingDeepLink(null);
   setBlocks([]);setStaffRole(null);setCanCreate(false);setNewConversation(false);setContactQuery("");
   inviteOperation.current=null;setInviteBusy(false);setIssuedInvite(null);setInviteQr(null);setRevokeInviteFor(null);
   setAccess(uid?"loading":"none");
   clearTimeout(authRestart);
   if(uid)authRestart=setTimeout(()=>{if(alive)void bootstrap();},0);
  });
  void bootstrap();
  return()=>{alive=false;clearTimeout(authRestart);inboxUid.current=null;groupFetchSeq.current+=1;directFetchSeq.current+=1;subscription.unsubscribe()};
 },[loadAccess,loadGroups,sessionCheckAttempt]);

 useEffect(()=>{
  const uid=me?.id;
  if(!uid||uid!==inboxUid.current||listLoading||listError||directListError||access!=="approved")return;
  inboxCache={uid,stamp:Date.now(),groups:groups.map(group=>({...group,role:undefined,createdBy:undefined,avatar:undefined,subtitle:group.description||"",preview:undefined})),direct:directThreads.map(thread=>({...thread,avatar_url:null,body:""}))};
 },[access,directListError,directThreads,groups,listError,listLoading,me?.id]);


 useEffect(()=>{visibleMessageIds.current=msgs.map(m=>m.id)},[msgs]);

 useLayoutEffect(()=>{
  chatMedia.current=null;
  setRec(false);
  setChatSearch(false);setCsq("");
  // Reply and message overlays must never refer to a message from another group.
  setReplyTo(null);setMentionQuery(null);setMenu(null);setConfirmDel(null);
  setReactBar(null);setEmojiPicker(null);setRxDetail(null);setMessageInfo(null);

  messageLoadSeq.current+=1;
  reactionRequestSeq.current+=1;
  const seed=selected&&me&&inboxUid.current===me.id?groupMemory.current.read(me.id,selected.id):undefined;
  setMsgs(seed??[]);setReactions({});setStarredIds(new Set());setReadCounts({});setDeliveredCounts({});
  if(seed?.length)requestAnimationFrame(()=>end.current?.scrollIntoView({behavior:"instant"}));
 },[selected?.id,me?.id]);

 useEffect(()=>{if(!selected||!me)return;
  const groupId=selected.id, uid=me.id;
  const history=coalesceRefresh(
   ()=>loadMsgs(groupId,uid),
   ()=>toast(L("Could not load messages. Please try again.","No se pudieron cargar los mensajes. Inténtalo de nuevo.","Não foi possível carregar as mensagens. Tente novamente.")),
  );
  const scope={uid,id:groupId,refresh:history.refresh};
  groupRefreshRef.current=scope;
  const refresh=history.refresh;
  void history.start();
  const c=supabase.channel(`chat:${uid}:${groupId}`).on("postgres_changes",{event:"*",schema:"public",table:"community_messages",filter:`group_id=eq.${groupId}`},refresh)
   .subscribe(status=>{if(status==="SUBSCRIBED")refresh()});
  const rc=supabase.channel(`rx:${uid}:${groupId}`).on("postgres_changes",{event:"*",schema:"public",table:"community_reactions"},(payload:any)=>{
   const ids=visibleMessageIds.current;
   const target=payload.new?.message_id??payload.old?.message_id;
   if(ids.length&&(!target||ids.includes(target)))void loadReactions(ids);
  }).subscribe();
  const onReturn=()=>{if(!document.hidden)refresh()};
  document.addEventListener("visibilitychange",onReturn);
  window.addEventListener("online",onReturn);
  return()=>{
   history.stop();
   if(groupRefreshRef.current===scope)groupRefreshRef.current=null;
   document.removeEventListener("visibilitychange",onReturn);window.removeEventListener("online",onReturn);
   messageLoadSeq.current+=1;reactionRequestSeq.current+=1;visibleMessageIds.current=[];
   void supabase.removeChannel(c);void supabase.removeChannel(rc);
  };
 },[selected?.id,me?.id,loadMsgs,loadReactions]);

 // group members (for @mentions and member actions)
 useEffect(()=>{if(!selected){setMembers([]);return}let alive=true;(async()=>{
  const{data:mm}=await db.from("community_group_members").select("user_id,role").eq("group_id",selected.id);
  const ids=(mm||[]).map((x:any)=>x.user_id);
  if(!ids.length){if(alive)setMembers([]);return}
  const{data:profs}=await db.from("profiles").select("id,username,avatar_url").in("id",ids);
  const pm=new Map((profs||[]).map((p:any)=>[p.id,p]));
  if(alive)setMembers((mm||[]).map((x:any)=>{const p:any=pm.get(x.user_id)||{};return{id:x.user_id,name:p.username||"Member",role:x.role,avatar:p.avatar_url}}));
 })();return()=>{alive=false}},[selected?.id]);

 // live profile identity: names/avatars always come from the user's own profile
 useEffect(()=>{
  const c=supabase.channel("profile-identity").on("postgres_changes",{event:"UPDATE",schema:"public",table:"profiles"},(payload:any)=>{
   const p:any=payload.new;if(!p?.id)return;
   const name=p.username||"Member";
   setSenders(prev=>prev[p.id]?{...prev,[p.id]:{name,avatar:p.avatar_url}}:prev);
   setMembers(prev=>prev.some(m=>m.id===p.id)?prev.map(m=>m.id===p.id?{...m,name,avatar:p.avatar_url}:m):prev);
   setMe(prev=>prev&&prev.id===p.id?{...prev,name,avatar:p.avatar_url}:prev);
  }).subscribe();
  return()=>{supabase.removeChannel(c)};
 },[]);

 // typing indicator (realtime broadcast only, nothing stored)
 useEffect(()=>{if(!selected||!me){typingChannel.current=null;setTyping({});return}
  setTyping({});
  const ch=supabase.channel(`typing:${selected.id}`,{config:{broadcast:{self:false}}})
   .on("broadcast",{event:"typing"},({payload}:any)=>{
    if(!payload?.id||payload.id===me.id)return;
    setTyping(v=>({...v,[payload.id]:{name:payload.name||"",at:Date.now()}}));
   })
   .subscribe();
  typingChannel.current=ch;
  const iv=window.setInterval(()=>setTyping(v=>{const now=Date.now();const next:typeof v={};let changed=false;Object.entries(v).forEach(([k,x])=>{if(now-x.at<4000)next[k]=x;else changed=true});return changed?next:v}),1500);
  return()=>{window.clearInterval(iv);typingChannel.current=null;supabase.removeChannel(ch)};
 },[selected?.id,me?.id]);

 const pingTyping=useCallback(()=>{
  const now=Date.now();
  if(!typingChannel.current||!me||now-lastTypingSent.current<1800)return;
  lastTypingSent.current=now;
  typingChannel.current.send({type:"broadcast",event:"typing",payload:{id:me.id,name:me.name}});
 },[me?.id,me?.name]);


 useEffect(()=>{if(!me||access!=="approved")return;
  const c=supabase.channel(`list:${me.id}`)
   .on("postgres_changes",{event:"*",schema:"public",table:"community_group_members",filter:`user_id=eq.${me.id}`},payload=>{if(payload.eventType==="DELETE")groupMemory.current.clear();void loadGroups(me.id)})
   .on("postgres_changes",{event:"*",schema:"public",table:"community_groups"},()=>loadGroups(me.id))
   .subscribe();
  return()=>{supabase.removeChannel(c)};
 },[me?.id,access,loadGroups]);


 const matchesChat=(name:string,preview:string)=>normalizeCommunitySearch(name+" "+preview).includes(normalizeCommunitySearch(q));
 const visible=groups.filter(g=>showArchived===!!g.archived&&(showArchived||((filter!=="unread"||g.unread>0)&&(filter!=="favorites"||!!g.favorite)))&&matchesChat(g.name,groupSubtitle(g)));

 useEffect(()=>{
  if(!selected||!me){setChatPrefs({wallpaper:"default",bubble:"#5C061F"});return}
  setChatPrefs(readChatPrefs(me.id,selected.id));
 },[selected?.id,me?.id]);
 const chatBackgroundStyle=chatPrefs.wallpaper.startsWith("data:image")
  ?{background:`url("${chatPrefs.wallpaper}") center / cover fixed`}
  :chatPrefs.wallpaper === "default" ? undefined : {background:wallpaperCss(chatPrefs.wallpaper)};

 const requestAccess=async()=>{
  if(!me)return;
  await loadAccess(me.id);
 };

 const joinPublicGroup=async(group:DiscoverGroup)=>{
  if(!me)return;
  const{error}=await db.from("community_group_members").insert({group_id:group.id,user_id:me.id,role:"member"});
  if(error&&error.code!=="23505"){toast(error.message||actionFailedLabel);return;}
  await loadGroups(me.id);
  await loadDiscover();
  toast(L("You joined the group","Te uniste al grupo","Você entrou no grupo"));
 };

 const refreshDirectThreads = useCallback(async () => {
  const uid=inboxUid.current;
  if(!uid)return;
  const seq=++directFetchSeq.current;
  const {data,error} = await supabase.rpc("community_direct_threads");
  if(inboxUid.current!==uid||directFetchSeq.current!==seq)return;
  setDirectListError(!!error);
  if(data) setDirectThreads(data);
 },[]);
 const communityUserId: string | undefined = me?.id;
 useEffect(() => {
  if (!communityUserId || access !== "approved") return;
  void refreshDirectThreads();
  const channel = supabase.channel(`community-direct-list:${communityUserId}`)
   .on("postgres_changes", {event:"*",schema:"public",table:"community_direct_messages",filter:`recipient_id=eq.${communityUserId}`}, () => {void refreshDirectThreads();})
   .on("postgres_changes", {event:"INSERT",schema:"public",table:"community_direct_messages",filter:`sender_id=eq.${communityUserId}`}, () => {void refreshDirectThreads();})
   .on("postgres_changes", {event:"INSERT",schema:"public",table:"community_group_members",filter:`user_id=eq.${communityUserId}`}, () => {void loadGroups(communityUserId);})
   .subscribe();
  const refreshAfterResume = () => {
   if(document.visibilityState==="visible"){void refreshDirectThreads();void loadGroups(communityUserId);}
  };
  document.addEventListener("visibilitychange",refreshAfterResume);
  return () => {document.removeEventListener("visibilitychange",refreshAfterResume);void supabase.removeChannel(channel);};
 },[communityUserId,access,refreshDirectThreads,loadGroups]);
 useEffect(()=>{
  if(!communityUserId||access!=="approved")return;
  let live=true;
  const reveal=async()=>{
   const peer=takeDirectPushOpen(communityUserId);
   if(!peer||peer===communityUserId||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(peer))return;
   // RLS prevents a deep link from exposing another account's messages.
   const response=await supabase.from("community_direct_messages").select("id").eq("sender_id",peer)
    .eq("recipient_id",communityUserId).limit(1).maybeSingle();
   if(!live||inboxUid.current!==communityUserId||response.error||!response.data)return;
   const profile=await supabase.from("profiles").select("username").eq("id",peer).maybeSingle();
   if(!live||inboxUid.current!==communityUserId)return;
   setSelected(null);setDirectPeer({id:peer,name:profile.data?.username||""});
  };
  void reveal();
  window.addEventListener("pf-push-direct",reveal);
  return()=>{live=false;window.removeEventListener("pf-push-direct",reveal);};
 },[communityUserId,access]);

 type DirectPreference={favorite?:boolean;archived?:boolean};
 type DirectPrefs=Record<string,DirectPreference>;
 const directPrefKey=communityUserId&&`pf_community_direct_layout_v1:${communityUserId}`;
 const [directPrefState,setDirectPrefState]=useState<{key:string;data:DirectPrefs}|null>(null);
 const directPrefs=useMemo<DirectPrefs>(()=>{
  if(!directPrefKey)return {};
  if(directPrefState?.key===directPrefKey)return directPrefState.data;
  try {
   const stored:unknown=JSON.parse(localStorage.getItem(directPrefKey)||"{}");
   return stored&&typeof stored==="object"&&!Array.isArray(stored)?stored as DirectPrefs:{};
  } catch { return {}; }
 },[directPrefKey,directPrefState]);
 const [directMenuId,setDirectMenuId]=useState<string>();
 useEffect(()=>{setDirectMenuId(undefined);},[communityUserId,showArchived,filter]);
 const saveDirectPref=(id:string,change:DirectPreference)=>{
  if(!directPrefKey)return;
  const next={...directPrefs,[id]:{...directPrefs[id],...change}};
  if(!next[id].favorite&&!next[id].archived) delete next[id];
  try {localStorage.setItem(directPrefKey,JSON.stringify(next));}catch{/* Keep the current UI usable if storage is unavailable. */}
  setDirectPrefState({key:directPrefKey,data:next});setDirectMenuId(undefined);
 };
 const unifiedChats = [
  ...visible.map(group=>({type:"group" as const, group, stamp:group.stamp??"", pinned:!!group.favorite})),
  ...directThreads.filter(thread=>showArchived===!!directPrefs[thread.id]?.archived
   &&(showArchived||(filter!=="groups"&&(filter!=="unread"||thread.unread>0)&&(filter!=="favorites"||!!directPrefs[thread.id]?.favorite)))
   && matchesChat(thread.username??"",thread.body))
   .map(thread=>({type:"direct" as const, thread, stamp:thread.created_at,pinned:!!directPrefs[thread.id]?.favorite})),
 ].sort((a,b)=>Number(b.pinned)-Number(a.pinned)||b.stamp.localeCompare(a.stamp));
 const createGroup=async(g:CreatedGroup):Promise<boolean>=>{
  if(!me||!canCreate){toast(t.noPermission);return false}
  let path:string|undefined;
  try {
   if(g.avatar?.startsWith("blob:")){
    const b=await fetch(g.avatar).then(r=>r.blob());
    const imagePath=`${me.id}/groups/${crypto.randomUUID()}.jpg`;
    const{error:uploadError}=await supabase.storage.from("community-media").upload(imagePath,b,{contentType:b.type||"image/jpeg"});
    if(uploadError){toast(uploadError.message||actionFailedLabel);return false}
    path=imagePath;
   }
   const invitedIds=Array.from(new Set((g.memberIds||[]).filter(id=>id!==me.id)));
   const {data:groupId,error}=await supabase.rpc("community_create_group", {
    _id:g.id,_name:g.name,_description:g.subtitle,_avatar:path??null,_members:invitedIds,
   });
   if(error||!groupId){toast(error?.message||actionFailedLabel);return false}
   if(invitedIds.length)void dispatchPush({kind:"invite",group_id:groupId,user_ids:invitedIds});
   await loadGroups(me.id);
   return true;
  } catch(e){
   toast(e instanceof Error?e.message:actionFailedLabel);
   return false;
  }
 };

 // Server-side push dispatch. Credentials stay on the server; failures never block chat.
 const dispatchPush=async(payload:any)=>{if(import.meta.env.VITE_PF_ISOLATED_STAGE === "1")return;try{await supabase.functions.invoke("community-push",{body:payload})}catch{/* push is best-effort */}};

 // The author must see a confirmed write even if the WebSocket missed it.
 const refreshAfterWrite=(id:string,uid:string)=>{
  const scope=groupRefreshRef.current;
  if(inboxUid.current===uid&&scope?.id===id&&scope.uid===uid)scope.refresh();
 };

 const send=async()=>{
  if(sendingRef.current||!draft.trim()||!selected||!me)return;
  const body=draft.trim().slice(0,10000);
  if(isBlockedContent(body)){toast(t.contentBlocked);return}
  sendingRef.current=true;setSending(true);
  const sentGroupId=selected.id;
  const originalReply=replyTo;
  const r=originalReply?.id||null;
  // Keep the composer intact until the database confirms the message.
  // A failed request must never discard the text or its reply target.
  try{
   const{data:inserted,error}=await db.from("community_messages").insert({group_id:selected.id,sender_id:me.id,body,reply_to:r}).select("id").single();
   if(error||!inserted?.id){
    toast(/CONTENT_BLOCKED/.test(error?.message||"")?t.contentBlocked:(error?.message||actionFailedLabel));
    return;
   }
   // The draft setter is bound to the original account/group, even when another
   // group is now visible. Never clear text edited since this send began.
   setDraft(current=>current.trim()===body?"":current);
   if(selectedGroupIdRef.current===sentGroupId&&inboxUid.current===me.id){
    setReplyTo(current=>current?.id===originalReply?.id?null:current);
   }
   refreshAfterWrite(sentGroupId,me.id);
   void dispatchPush({kind:"message",message_id:inserted.id});
  }catch(e){
   toast(e instanceof Error?e.message:actionFailedLabel);
  }finally{
   sendingRef.current=false;setSending(false);
  }
 };

 const upload=async(f?:File):Promise<VoiceSendOutcome>=>{
  if(!f||!selected||!me)return "retryable";
  if(f.size>50*1024*1024){toast(L("Files must be 50 MB or smaller.","Los archivos deben ser de 50 MB o menos.","Os arquivos devem ter no máximo 50 MB."));return "retryable"}
  const originalReply=replyTo;
  const kind=f.type.startsWith("image/")?"image":f.type.startsWith("video/")?"video":f.type.startsWith("audio/")?"audio":"document";
  const safe=(f.name.replace(/[^\w.-]+/g,"_").replace(/^\.+/,"").slice(-100)||"attachment");
  const path=`${me.id}/${selected.id}/${Date.now()}-${crypto.randomUUID()}-${safe}`;
  let savingMessage=false;
  const unconfirmed=()=>{
   // The insert may have committed. Keep the media and reconcile the chat; do not offer a second insert.
   refreshAfterWrite(selected.id,me.id);
   toast(t.voiceSendUnconfirmed);
   return "unconfirmed" as const;
  };
  try{
   const{error:uploadError}=await supabase.storage.from("community-media").upload(path,f,{contentType:f.type||"application/octet-stream",upsert:false});
   if(uploadError){toast(uploadError.message||actionFailedLabel);return "retryable"}
   const r=originalReply?.id||null;
   savingMessage=true;
   const{data:inserted,error:messageError}=await db.from("community_messages").insert({group_id:selected.id,sender_id:me.id,media_url:path,media_type:kind,reply_to:r}).select("id").single();
   if(messageError||!inserted?.id){
    // Only errors that explicitly reject the row make retry/cleanup safe.
    if(!["42501","23502","23503","23514","22P02"].includes(messageError?.code))return unconfirmed();
    void supabase.storage.from("community-media").remove([path]);
    toast(messageError?.message||actionFailedLabel);
    return "retryable";
   }
   if(selectedGroupIdRef.current===selected.id&&inboxUid.current===me.id){
    setReplyTo(current=>current?.id===originalReply?.id?null:current);
   }
   refreshAfterWrite(selected.id,me.id);
   void dispatchPush({kind:"message",message_id:inserted.id});
   return "sent";
  }catch(e){
   if(savingMessage)return unconfirmed();
   toast(e instanceof Error?e.message:actionFailedLabel);
   return "retryable";
  }
 };


 const deleteMsg=async(m:Msg)=>{
  if(!me||!selected)return;
  if(!(m.sender_id===me.id||canManageGroup(selected)))return;
  const deletedAt=new Date().toISOString();
  const{error}=await db.from("community_messages").update({deleted_at:deletedAt}).eq("id",m.id);
  if(error){toast(error.message||actionFailedLabel);return}
  setConfirmDel(null);setMenu(null);
  setMsgs(v=>v.map(x=>x.id===m.id?{...x,deleted_at:deletedAt,url:undefined}:x));
 };

 const toast=(s:string)=>{setFlash(s);window.setTimeout(()=>setFlash(""),1600)};
  const openReactionDetails=(m:Msg)=>{
   setMenu(null);setReactBar(null);setEmojiPicker(null);setRxDetail(m);
   const ids=Array.from(new Set((reactions[m.id]||[]).map(reaction=>reaction.user_id)));
   if(ids.length)loadSenders(ids);
  };
 const react=async(m:Msg,emoji:string)=>{
  if(!me)return;setMenu(null);setReactBar(null);setEmojiPicker(null);
  // An older reaction fetch must not replace the reaction just applied to this message.
  reactionRequestSeq.current += 1;
  const previous=reactions[m.id]||[];
  const mine=previous.find(r=>r.user_id===me.id);
  const remove=mine?.emoji===emoji;
   setReactions(v=>{const list=(v[m.id]||[]).filter(r=>r.user_id!==me.id);return{...v,[m.id]:remove?list:[...list,{user_id:me.id,emoji}]}});
   const{error}=remove
    ?await db.from("community_reactions").delete().eq("message_id",m.id).eq("user_id",me.id)
    :await db.from("community_reactions").upsert({message_id:m.id,user_id:me.id,emoji},{onConflict:"message_id,user_id"});
   if(error){
    // Do not overwrite a newer reaction if another tap happened while this request was pending.
    setReactions(v=>{
     const currentMine=(v[m.id]||[]).find(r=>r.user_id===me.id);
     const expected=remove?undefined:emoji;
     if(currentMine?.emoji!==expected)return v;
     const others=(v[m.id]||[]).filter(r=>r.user_id!==me.id);
     const oldMine=previous.find(r=>r.user_id===me.id);
     return {...v,[m.id]:oldMine?[...others,oldMine]:others};
    });
    toast(actionFailedLabel);
   }
 };
 const toggleStar=async(m:Msg)=>{
  setMenu(null);
  const uid=me?.id;
  if(!uid)return;
  const wasStarred=starredIds.has(m.id);
  setStarredIds(prev=>{const next=new Set(prev);if(wasStarred)next.delete(m.id);else next.add(m.id);return next});
  const{error}=wasStarred
   ?await db.from("community_message_stars").delete().eq("message_id",m.id).eq("user_id",uid)
   :await db.from("community_message_stars").insert({message_id:m.id,user_id:uid});
  if(error){
   console.error("Star update failed",error);
   setStarredIds(prev=>{const next=new Set(prev);if(wasStarred)next.add(m.id);else next.delete(m.id);return next});
   toast(starErrorToast);
   return;
  }
  toast(wasStarred?unstarredToast:starredToast);
 };
 const copyMsg=async(m:Msg)=>{
  setMenu(null);
  try{await navigator.clipboard.writeText(m.body||m.url||"");toast(copiedLabel)}catch{/* unavailable */}
 };
 const forwardMsg=async(m:Msg)=>{
  setMenu(null);
  const text=m.body||"";
  const url=m.url||"";
  try{
   if(navigator.share){await navigator.share({text:text||undefined,url:url||undefined});return}
   await navigator.clipboard.writeText([text,url].filter(Boolean).join("\n"));
   toast(sharedLabel);
  }catch{/* cancelled or unavailable */}
 };


 const openMessageInfo=async(m:Msg)=>{
   if(!me||!m.mine||!selected)return;
   setMenu(null);setMessageInfo(m);setMessageInfoReads([]);setMessageInfoPlays([]);setMessageInfoDeliveries([]);setMessageInfoMembers([]);setMessageInfoBusy(true);
   const membersPromise=db.from("community_group_members").select("user_id,role").eq("group_id",selected.id);
  const readsPromise=db.from("community_message_reads").select("user_id,read_at").eq("message_id",m.id).order("read_at",{ascending:true});
  const deliveriesPromise=db.from("community_message_deliveries").select("user_id,delivered_at").eq("message_id",m.id).order("delivered_at",{ascending:true});
  const playsPromise=m.media_type==="audio"?db.from("community_audio_plays").select("user_id,played_at").eq("message_id",m.id).order("played_at",{ascending:true}):Promise.resolve({data:[],error:null});
   const [{data:memberRows,error:memberError},{data:reads,error:readError},{data:deliveries,error:deliveryError},{data:plays,error:playError}]=await Promise.all([membersPromise,readsPromise,deliveriesPromise,playsPromise]);
   const recipientRows=(memberRows||[]).filter((row:any)=>row.user_id!==m.sender_id);
   const recipientIds=recipientRows.map((row:any)=>row.user_id);
   const{data:profiles,error:profileError}=recipientIds.length?await db.from("profiles").select("id,username,avatar_url").in("id",recipientIds):{data:[],error:null};
  setMessageInfoBusy(false);
   if(memberError||profileError||readError||playError||deliveryError){toast(memberError?.message||profileError?.message||readError?.message||deliveryError?.message||playError?.message||actionFailedLabel);return}
   const currentIds=new Set(recipientIds);
   const profileMap=new Map((profiles||[]).map((profile:any)=>[profile.id,profile]));
    const currentMembers:GroupMember[]=recipientRows.map((row:any)=>{const profile:any=profileMap.get(row.user_id)||{};return{id:String(row.user_id),name:String(profile.username||t.member),role:row.role?String(row.role):undefined,avatar:profile.avatar_url?String(profile.avatar_url):null}});
   setMessageInfoMembers(currentMembers);
   setMembers(previous=>{
    const currentMap=new Map(currentMembers.map(member=>[member.id,member]));
    if(m.sender_id===me.id)currentMap.set(me.id,{id:me.id,name:me.name||t.member,avatar:me.avatar});
     return Array.from(currentMap.values()) as GroupMember[];
   });
   setMessageInfoReads((reads||[]).filter((receipt:any)=>currentIds.has(receipt.user_id)));
   setMessageInfoDeliveries((deliveries||[]).filter((receipt:any)=>currentIds.has(receipt.user_id)));
   setMessageInfoPlays((plays||[]).filter((receipt:any)=>currentIds.has(receipt.user_id)));
 };

 const beginMessageGesture=(event:React.PointerEvent<HTMLDivElement>,m:Msg)=>{
  const target=event.target as HTMLElement;
  if(event.pointerType === "mouse" && event.button !== 0)return;
  if(target.closest("[data-message-gesture-ignore],a,video,input")||target.closest("button:not([data-message-swipe-control])"))return;
  if(press.current){window.clearTimeout(press.current);press.current=null}
  swipe.current={id:m.id,x:event.clientX,y:event.clientY,pointerId:event.pointerId,locked:false,offset:0};
  const messageElement=event.currentTarget;
  // Fast, deliberate long press: quick enough to feel native without firing on normal taps.
  press.current=window.setTimeout(()=>{
   press.current=null;
   if(swipe.current?.id!==m.id)return;
   placeReactionMenu(messageElement);
   setMenu(null);setEmojiPicker(null);setReactBar(m);
   try{navigator.vibrate?.(8)}catch{/* optional haptic */}
  },520);
 };
 const moveMessageGesture=(event:React.PointerEvent<HTMLDivElement>,m:Msg)=>{
  const active=swipe.current;
  if(!active||active.id!==m.id||active.pointerId!==event.pointerId)return;
  const dx=event.clientX-active.x,dy=event.clientY-active.y;
  // Give fingers a little natural movement before cancelling long press.
  if((Math.abs(dx)>10||Math.abs(dy)>10)&&press.current){window.clearTimeout(press.current);press.current=null}
  if(!active.locked){
   if(Math.abs(dy)>12&&Math.abs(dy)>Math.abs(dx)*1.15){swipe.current=null;setSwipeVisual(null);return}
   // Own messages swipe left for Message Info. Any message can swipe right to Reply.
   const horizontal=Math.abs(dx)>9&&Math.abs(dx)>Math.abs(dy)+3;
   const allowed=horizontal&&((m.mine&&dx<0)||dx>0);
   if(!allowed)return;
   active.locked=true;
   if(press.current){window.clearTimeout(press.current);press.current=null}
   setReactBar(null);
   try{event.currentTarget.setPointerCapture(event.pointerId)}catch{/* iOS may already own pointer */}
  }
  const direction=m.mine&&dx<0?-1:1;
  if((direction<0&&dx>=0)||(direction>0&&dx<=0))return;
  event.preventDefault();
  const distance=Math.min(92,Math.max(0,Math.abs(dx)-2));
  const translated=distance<=52?distance:52+(distance-52)*0.28;
  active.offset=direction*translated;
  setSwipeVisual({id:m.id,offset:active.offset});
 };
 const endMessageGesture=(event:React.PointerEvent<HTMLDivElement>,m:Msg)=>{
  if(press.current){window.clearTimeout(press.current);press.current=null}
  const active=swipe.current;
  swipe.current=null;
  setSwipeVisual(null);
  if(active?.id===m.id&&active.locked){
   suppressSwipeClick.current=m.id;
   window.setTimeout(()=>{if(suppressSwipeClick.current===m.id)suppressSwipeClick.current=null},220);
  }
  if(active?.id===m.id&&active.locked&&Math.abs(active.offset)>=32){
   try{navigator.vibrate?.(6)}catch{/* optional haptic */}
   if(active.offset>0)setReplyTo(m);
   else if(m.mine)openMessageInfo(m);
  }
  try{if(event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId)}catch{/* ignore */}
 };
 const cancelMessageGesture=(event:React.PointerEvent<HTMLDivElement>)=>{
  if(press.current){window.clearTimeout(press.current);press.current=null}
  swipe.current=null;
  setSwipeVisual(null);
  try{if(event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId)}catch{/* ignore */}
 };

 const reportAudioPlayed=async(m:Msg)=>{
  if(!me||m.mine||m.media_type!=="audio")return;
  await db.from("community_audio_plays").upsert({message_id:m.id,user_id:me.id,played_at:new Date().toISOString()},{onConflict:"message_id,user_id"});
 };

 const submitReport=async()=>{
  if(!me||!reportFor||reportFor.sender_id===me.id||busyMod)return;
  setBusyMod(true);
  try{
   const{error}=await db.from("community_reports").insert({reporter_id:me.id,reported_user_id:reportFor.sender_id,message_id:reportFor.id,group_id:selected?.id||null,reason:reportReason,details:reportNote.trim()||null,status:"pending"});
   if(error)throw error;
   setReportFor(null);setReportNote("");setReportReason("harassment");toast(t.reportSent);
  }catch(error){toast(error instanceof Error?error.message:actionFailedLabel)}
  finally{setBusyMod(false)}
 };
 const confirmBlock=async()=>{
  if(!me||!blockFor||blockFor.sender_id===me.id||busyMod)return;
  setBusyMod(true);
  const target=blockFor.sender_id;
  try{
   const{error}=await db.from("community_blocks").insert({blocker_id:me.id,blocked_id:target});
   if(error)throw error;
   setBlocks(v=>Array.from(new Set([...v,target])));
   setBlockFor(null);toast(t.blockedDone);
  }catch(error){toast(error instanceof Error?error.message:actionFailedLabel)}
  finally{setBusyMod(false)}
 };
 const memberUpdate=async(ch:any)=>{if(!selected||!me)return;const{muted,archived,favorite,mutedUntil}=ch;const safe:any={};if(muted!==undefined)safe.muted=muted;if(archived!==undefined)safe.archived=archived;if(favorite!==undefined)safe.favorite=favorite;if(mutedUntil!==undefined)safe.muted_until=mutedUntil;if(!Object.keys(safe).length)return;const{error}=await db.from("community_group_members").update(safe).eq("group_id",selected.id).eq("user_id",me.id);if(error){toast(error.message||actionFailedLabel);return}setSelected(s=>s?{...s,...ch}:s);setGroups(v=>v.map(g=>g.id===selected.id?{...g,...ch}:g));toast(savedLabel)};
 const saveGroup=async()=>{if(!selected||!canManageGroup(selected))return;const nextName=name.trim()||selected.name;const nextDesc=desc.trim();const{data,error}=await db.from("community_groups").update({name:nextName,description:nextDesc,updated_at:new Date().toISOString()}).eq("id",selected.id).select("id").maybeSingle();if(error||!data){toast(error?.message||t.noPermission);return}setSelected(s=>s?{...s,name:nextName,description:nextDesc,subtitle:nextDesc||s.subtitle}:s);setGroups(v=>v.map(g=>g.id===selected.id?{...g,name:nextName,description:nextDesc,subtitle:nextDesc||g.subtitle}:g));setEdit(false);toast(savedLabel)};
 const changePhoto=async(f?:File)=>{if(!f||!selected||!me||!canManageGroup(selected))return;if(!["image/jpeg","image/png","image/webp","image/gif"].includes(f.type)||f.size>10*1024*1024){toast(L("Choose an image under 10 MB.","Elige una imagen de menos de 10 MB.","Escolha uma imagem com menos de 10 MB."));return}const ext=f.type==="image/png"?"png":f.type==="image/webp"?"webp":f.type==="image/gif"?"gif":"jpg";const path=`${me.id}/groups/${selected.id}-${Date.now()}-${crypto.randomUUID()}.${ext}`;const{error:uploadError}=await supabase.storage.from("community-media").upload(path,f,{contentType:f.type,upsert:false});if(uploadError){toast(uploadError.message||actionFailedLabel);return}const{data:updated,error:updateError}=await db.from("community_groups").update({avatar_url:path}).eq("id",selected.id).select("id").maybeSingle();if(updateError||!updated){void supabase.storage.from("community-media").remove([path]);toast(updateError?.message||t.noPermission);return}const url=await signed(path);setSelected(s=>s?{...s,avatar:url}:s);setGroups(v=>v.map(g=>g.id===selected.id?{...g,avatar:url}:g));toast(photoUpdatedLabel)};
 const deleteGroupNow=async()=>{
  if(!selected||!me||!canDeleteGroup(selected))return;
  const {data,error}=await db.from("community_groups").delete().eq("id",selected.id).select("id").maybeSingle();
  if(error||!data){toast(t.noPermission);return}
  setConfirmDelGroup(false);setEdit(false);setSelected(null);setInfo(false);
  await loadGroups(me.id);toast(L("Group deleted","Grupo eliminado","Grupo excluído"));
 };
 const leave=async()=>{if(!selected||!me)return;if(selected.role==="owner"||selected.createdBy===me.id){setConfirmLeave(false);toast(ownerLeaveBlockedLabel);return}const{error}=await db.from("community_group_members").delete().eq("group_id",selected.id).eq("user_id",me.id);if(error){toast(error.message||actionFailedLabel);return}setConfirmLeave(false);setSelected(null);setInfo(false);await loadGroups(me.id);toast(lang==="es"?"Saliste del grupo":lang==="pt"?"Você saiu do grupo":"You left the group")};

 // ---- invite links ----
 const buildInviteUrl=(token:string)=>`${import.meta.env.VITE_PF_ISOLATED_STAGE === "1" ? import.meta.env.VITE_SUPABASE_URL : "https://prayerandfire.app"}/community?invite=${encodeURIComponent(token)}`;
 const shareInviteLink=async(url:string)=>{
  try{
   if(Capacitor.isNativePlatform()){await Share.share({title:selected?.name,text:inviteLinkLabel,url});return}
   if(navigator.share){await navigator.share({title:selected?.name,text:inviteLinkLabel,url});return}
   await navigator.clipboard.writeText(url);toast(inviteLinkCopiedLabel);
  }catch(error){
   if(error instanceof Error && (error.name==="AbortError"||/cancel/i.test(error.message)))return;
   try{await navigator.clipboard.writeText(url);toast(inviteLinkCopiedLabel)}catch{toast(actionFailedLabel)}
  }
 };
 const runInviteMutation=async(kind:"create"|"revoke")=>{
  if(!selected||!me||!canManageGroup(selected)||inboxUid.current!==me.id||inviteOperation.current)return;
  const groupId=selected.id,uid=me.id;
  if(kind==="create"?!!inviteLink:revokeInviteFor!==groupId)return;
  const request={};
  inviteOperation.current=request;
  const ownsResponse=()=>inviteOperation.current===request&&inboxUid.current===uid;
  setInviteBusy(true);
  try{
   const{data,error}=await db.rpc(kind==="create"?"create_group_invite_link":"revoke_group_invite_links",{_group_id:groupId});
   if(!ownsResponse())return;
   if(error){toast(/NO_PERMISSION/.test(error.message||"")?t.noPermission:(error.message||actionFailedLabel));return}
   if(kind==="create"){
    if(typeof data!=="string"||!/^[0-9a-f]{40}$/i.test(data)){toast(actionFailedLabel);return}
    setIssuedInvite({uid,groupId,url:buildInviteUrl(data)});toast(inviteLinkReadyLabel);
   }else{
    setIssuedInvite(current=>current?.groupId===groupId?null:current);
    setInviteQr(null);
    setRevokeInviteFor(current=>current===groupId?null:current);
    toast(savedLabel);
   }
  }catch(e){if(ownsResponse())toast(e instanceof Error?e.message:actionFailedLabel)}
  finally{if(inviteOperation.current===request){inviteOperation.current=null;setInviteBusy(false)}}
 };
 const dismissGroupInvite=()=>{
  setIncomingGroupInvite(null);
  const url=new URL(window.location.href);
  url.searchParams.delete("invite");
  window.history.replaceState(window.history.state,"",url.pathname+url.search+url.hash);
 };
 useEffect(()=>{
  if(access!=="approved"||!me)return;
  const token=new URLSearchParams(window.location.search).get("invite");
  if(token&&/^[0-9a-f]{40}$/i.test(token))setIncomingGroupInvite(token);
 },[access,me?.id]);
 const acceptGroupInvite=async()=>{
  if(!incomingGroupInvite||!me||acceptingGroupInvite)return;
  const uid=me.id;
  setAcceptingGroupInvite(true);
  try{
   const{data,error}=await db.rpc("join_group_by_invite_token",{_token:incomingGroupInvite});
   if(inboxUid.current!==uid)return;
   if(error){toast(actionFailedLabel);return;}
   dismissGroupInvite();
   if(data?.status==="joined"){void loadGroups(uid);toast(inviteJoinedLabel)}
   else if(data?.status==="already_member")toast(inviteAlreadyLabel);
   else if(data?.status==="not_approved")toast(inviteNotApprovedLabel);
   else toast(inviteInvalidLabel);
  }catch{if(inboxUid.current===uid)toast(actionFailedLabel);}
  finally{setAcceptingGroupInvite(false);}
 };

 // ---- push notifications: only resume users who already opted in ----
 useEffect(()=>{if(access!=="approved"||!me)return;
  if(!openedFromNativePush&&pushPreferred())void resumePush();
 },[access,me?.id,openedFromNativePush]);

 // ---- notification tap deep link ----
 useEffect(()=>{
  const params=new URLSearchParams(window.location.search);
  const g=params.get("group");
  if(g){setPendingDeepLink({groupId:g,messageId:params.get("message")||undefined,call:params.get("call")==="1"});params.delete("group");params.delete("message");params.delete("call");window.history.replaceState({},"",`${window.location.pathname}${params.toString()?`?${params}`:""}`)}
 },[]);

 useEffect(()=>{
  if(access!=="approved"||!communityUserId)return;
  const onOpen=()=>{
   const stored=takePushOpen(communityUserId);
   if(stored)setPendingDeepLink({...stored,owner:communityUserId});
  };
  onOpen();
  window.addEventListener("pf-push-open",onOpen);
  return()=>window.removeEventListener("pf-push-open",onOpen);
 },[access,communityUserId]);

 useEffect(()=>{
  const d=pendingDeepLink;
  if(!d||access!=="approved"||!me?.id)return;
  if(d.owner&&d.owner!==me.id){setPendingDeepLink(null);return;}
  if (d.call && d.groupId === GENERAL_PRAYER_ROOM_ID) {
   setPendingDeepLink(null);
   openCall({groupId:GENERAL_PRAYER_ROOM_ID,name:GENERAL_PRAYER_ROOM_NAME,userId:me.id,userName:me.name||t.member,userAvatar:me.avatar,language:lang,notifyOnStart:false});
   return;
  }
  if(d.owner){
   if(freshMembership?.uid!==d.owner)return;
   if(!freshMembership.ids.includes(d.groupId)){setPendingDeepLink(null);return;}
  }
  const target=groups.find(x=>x.id===d.groupId);
  if(!target)return;
  setPendingDeepLink(null);
  setInfo(false);
  setSelected(target);
  if(d.call)openCall({groupId:target.id,name:target.name,userId:me.id,userName:me.name||t.member,userAvatar:me.avatar,language:lang,notifyOnStart:false});
  if(d.messageId)window.setTimeout(()=>jumpToMsg(d.messageId!),900);
 },[pendingDeepLink,groups,freshMembership,access,me,lang,t.member,openCall]);

 // ---- pinned messages ----

 const pinned=useMemo(()=>msgs.filter(m=>m.pinned_at&&!m.deleted_at).sort((a,b)=>String(b.pinned_at).localeCompare(String(a.pinned_at))),[msgs]);
 const togglePin=async(m:Msg)=>{
  setMenu(null);
  if(!selected||!canManageGroup(selected)){toast(t.noPermission);return}
  const next=m.pinned_at?null:new Date().toISOString();
  const{error}=await db.from("community_messages").update({pinned_at:next}).eq("id",m.id);
  if(error){toast(/NO_PERMISSION/.test(error.message||"")?t.noPermission:(error.message||actionFailedLabel));return}
  setMsgs(v=>v.map(x=>x.id===m.id?{...x,pinned_at:next}:x));
  if(next)dispatchPush({kind:"pinned",message_id:m.id});
  toast(next?pinnedDoneLabel:unpinnedDoneLabel);

 };
 const jumpToMsg=(id:string)=>{
  const el=msgRefs.current[id];
  if(!el)return;
  el.scrollIntoView({behavior:"smooth",block:"center"});
  setHighlightMsg(id);window.setTimeout(()=>setHighlightMsg(h=>h===id?null:h),1600);
 };

 // ---- mute durations ----
 const muteFor=async(hours:number|null)=>{
  setMuteSheet(false);
  if(hours===0){await memberUpdate({muted:false,mutedUntil:null});return}
  const until=hours?new Date(Date.now()+hours*3600000).toISOString():null;
  await memberUpdate({muted:true,mutedUntil:until});
 };
 const muteActive=(g:Group|null)=>!!g?.muted&&(!g.mutedUntil||new Date(g.mutedUntil).getTime()>Date.now());

 // ---- @mentions ----
 const onDraftChange=(value:string)=>{
  setDraft(value);
  pingTyping();
  const m=value.match(/(?:^|\s)@([\p{L}\w.]*)$/u);
  setMentionQuery(m?m[1].toLowerCase():null);
 };
 const mentionOptions=useMemo(()=>{
  if(mentionQuery===null)return[] as GroupMember[];
  return members.filter(p=>p.id!==me?.id&&p.name.toLowerCase().includes(mentionQuery)).slice(0,5);
 },[mentionQuery,members,me?.id]);
 const pickMention=(p:GroupMember)=>{
  setDraft(d=>d.replace(/@([\p{L}\w.]*)$/u,`@${p.name.replace(/\s+/g,"")} `));
  setMentionQuery(null);
 };
 const renderBody=(text:string)=>text.split(/(@[\p{L}\w.]+)/u).map((part,i)=>part.startsWith("@")?<span key={i} className="font-bold text-[#E7BC7B] bg-[#5C061F]/30 rounded px-0.5">{part}</span>:<React.Fragment key={i}>{part}</React.Fragment>);
 const messageStatus=(m:Msg):"sent"|"delivered"|"read"=>readCounts[m.id]?"read":deliveredCounts[m.id]?"delivered":"sent";
 const messageStatusIcon=(m:Msg)=>messageStatus(m)==="read"?<CheckCheck className="w-3.5 h-3.5 text-sky-200 drop-shadow-[0_0_1px_#172033]"/>:messageStatus(m)==="delivered"?<CheckCheck className="w-3.5 h-3.5 text-white drop-shadow-[0_0_1px_#172033]"/>:<Check className="w-3.5 h-3.5 text-white drop-shadow-[0_0_1px_#172033]"/>;
 const receiptRows=(receipts:Array<ReadReceipt|DeliveryReceipt|PlayReceipt>,timeKey:"read_at"|"delivered_at"|"played_at")=>receipts.length===0?<div className="px-4 pb-4 text-sm text-muted-foreground">—</div>:receipts.map(receipt=>{const person=messageInfoMembers.find(member=>member.id===receipt.user_id);if(!person)return null;const timestamp=String((receipt as any)[timeKey]);return <div key={receipt.user_id} className="mx-4 flex items-center gap-3 border-t border-border py-3 first:border-t-0"><div className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-full bg-muted font-bold text-primary ring-1 ring-border">{person.avatar?<img src={person.avatar} alt="" className="h-full w-full object-cover"/>:person.name[0]?.toUpperCase()}</div><div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold text-foreground">{person.name}</div><div className="text-xs text-muted-foreground">{new Date(timestamp).toLocaleDateString()}</div></div><time className="shrink-0 text-sm tabular-nums text-muted-foreground">{new Date(timestamp).toLocaleTimeString([],{hour:"numeric",minute:"2-digit"})}</time></div>});


 const watchedPrayerGroups = groups.map(group => group.id).filter(id=>id!==GENERAL_PRAYER_ROOM_ID).sort().join(",");
 const prayerObserverId = me?.id as string | undefined;
 useEffect(() => {
  if (access !== "approved" || !prayerObserverId || !watchedPrayerGroups) return;
  let disposed = false;
  const watches: ReturnType<typeof supabase.channel>[] = [];
  const update = (id: string, people: PreviewParticipant[]) => {
   if (disposed) return;
   setGroupPrayerActivity(current => JSON.stringify(current[id] ?? []) === JSON.stringify(people)
    ? current : { ...current, [id]: people });
  };

  void (async () => {
   await voiceChannelClosed.current.catch(() => {});
   const { data: { session } } = await supabase.auth.getSession();
   if (disposed || session?.user.id !== prayerObserverId) return;
   await supabase.realtime.setAuth();
   if (disposed) return;
   for (const id of watchedPrayerGroups.split(",")) {
    if (id === activeRoomId) continue;
    const watch = supabase.channel(`voice-room:${id}`, {
     config: { private: true, presence: { key: `observer:${prayerObserverId}` } },
    });
    watches.push(watch);
    watch.on("presence", { event: "sync" }, () => {
     update(id, previewParticipants(watch.presenceState<{ name?: string; muted?: boolean; speakingAt?: number }>(), Date.now()));
    }).subscribe(status => {
     if (status !== "SUBSCRIBED") update(id, []);
    });
   }
  })().catch(() => {});
  return () => {
   disposed = true;
   setGroupPrayerActivity({});
   voiceChannelClosed.current = Promise.all([voiceChannelClosed.current, ...watches.map(watch => supabase.removeChannel(watch))]);
  };
 }, [access, activeRoomId, prayerObserverId, watchedPrayerGroups, voiceChannelClosed]);

 const generalPrayerWasLive = useRef<boolean | null>(null);
 const generalPrayerNotice = L("The general prayer room is live", "La sala general de oración está en vivo", "A sala geral de oração está ao vivo");
 const generalPrayerNoticeRef=useRef(generalPrayerNotice);
 generalPrayerNoticeRef.current=generalPrayerNotice;
 const generalPrayerLive = connectedRoomId === GENERAL_PRAYER_ROOM_ID || (liveRooms[GENERAL_PRAYER_ROOM_ID] ?? 0) > 0;
 useEffect(() => {
  if (activeRoomId === GENERAL_PRAYER_ROOM_ID || !me?.id || access !== "approved") return;
  const id = GENERAL_PRAYER_ROOM_ID;
  let stopped = false;
  let watch: ReturnType<typeof supabase.channel> | undefined;
  const updateCount = (id: string, count: number) => {
   if (!stopped) setLiveRooms(current => current[id] === count ? current : { ...current, [id]: count });
  };
  void (async () => {
   await voiceChannelClosed.current;
   const { data: { session } } = await supabase.auth.getSession();
   if (!session || stopped) return;
   await supabase.realtime.setAuth();
   if (stopped) return;
   const generalWatch = supabase.channel(`voice-room:${id}`, { config: { private: true, presence: { key: `observer:${me.id}` } } });
   watch = generalWatch;
   generalWatch.on("presence", { event: "sync" }, () => {
    const ids = Object.entries(generalWatch.presenceState())
     .filter(([key, entries]) => /^[a-f0-9-]{36}$/i.test(key) && entries.length > 0).map(([key]) => key).sort();
    const count = ids.length;
    if (!stopped) {
     if (count > 0 && generalPrayerWasLive.current === false && pushPreferred()) {
      communityToast.info(generalPrayerNoticeRef.current, { id: GENERAL_PRAYER_ROOM_ID });
     }
     generalPrayerWasLive.current = count > 0;
     setLivePrayerIds(current => current.join(",") === ids.join(",") ? current : ids);
    }
    updateCount(id, count);
   });
   generalWatch.subscribe(state => { if (state !== "SUBSCRIBED") { updateCount(id, 0); if (!stopped) setLivePrayerIds([]); } });
  })().catch(() => {});
  return () => {
   stopped = true;
   setLiveRooms({});
   setLivePrayerIds([]);
   if (watch) voiceChannelClosed.current = Promise.all([voiceChannelClosed.current, supabase.removeChannel(watch)]);
  };
 }, [activeRoomId, me?.id, access, voiceChannelClosed]);
 useEffect(() => {
  let cancelled = false;
  setLivePrayerProfiles([]);
  if (livePrayerIds.length) {
   void (async () => {
    const { data } = await supabase.from("profiles").select("id,avatar_url,username").in("id", livePrayerIds.slice(0, 3));
    if (!cancelled) setLivePrayerProfiles(data ?? []);
   })();
  }
  return () => { cancelled = true; };
 }, [livePrayerIds]);
 const participantCount = (count: number) => count === 1
  ? L("1 participant", "1 participante", "1 participante")
  : L(`${count} participants`, `${count} participantes`, `${count} participantes`);

 const livePrayerHost = livePrayerIds.length === 1 ? livePrayerProfiles[0]?.username : null;
 const livePrayerSubtitle = livePrayerHost
  ? L(`👋 ${livePrayerHost} wants to talk…`, `👋 ${livePrayerHost} quiere hablar…`, `👋 ${livePrayerHost} quer falar…`)
  : participantCount(livePrayerIds.length);

 const livePrayerInvite = !activeRoomId && me?.id && livePrayerIds.length > 0 && (
  <div className="flex min-h-14 shrink-0 items-center gap-2 border-b border-border bg-card px-3 py-1">
   <span className="size-2 shrink-0 rounded-full bg-emerald-500" aria-hidden="true" />
   <span className="flex -space-x-1">
    {livePrayerProfiles.map(person => (
     <span key={person.id} className="relative grid size-7 place-items-center rounded-full bg-secondary text-xs ring-2 ring-card">
      {person.username?.charAt(0).toUpperCase()}
      {person.avatar_url && <img src={person.avatar_url} alt="" className="absolute inset-0 size-full rounded-full object-cover"
       onError={event => { event.currentTarget.hidden = true; }} />}
     </span>
    ))}
   </span>
   <span className="min-w-0 flex-1">
    <span className="block truncate text-xs font-semibold">{GENERAL_PRAYER_ROOM_NAME}</span>
    <span className="block truncate text-xs text-muted-foreground">{livePrayerSubtitle}</span>
   </span>
   <button type="button" className="min-h-11 shrink-0 rounded-full bg-emerald-700 px-3 text-xs font-semibold text-white"
    onClick={() => openCall({ groupId: GENERAL_PRAYER_ROOM_ID, name: GENERAL_PRAYER_ROOM_NAME,
     userId: me.id, userName: me.name || t.member, userAvatar: me.avatar, language: lang }, true)}>
    {L("Join", "Unirse", "Participar")}
   </button>
  </div>
 );

 // Home opens the existing confirmation instead of starting a call.
 useEffect(()=>{
  if(access!=="approved"||!me?.id||location.state?.openGeneralPrayerPrompt!==true)return;
  setGeneralInviteMode("none");setGeneralInviteGroups([]);setGeneralCallPrompt(true);
  const {openGeneralPrayerPrompt: _consumed, ...state}=location.state;
  navigate(location.pathname+location.search+location.hash,{replace:true,state});
 },[access,me?.id,location,navigate]);

 if(sessionCheckFailed&&access==="loading")return <div className="fixed inset-0 grid place-items-center bg-background px-6 text-center">
  <div role="alert" className="space-y-4">
   <p>{L("Could not check your connection to Community.","No se pudo comprobar la conexión con Comunidad.","Não foi possível verificar a conexão com a Comunidade.")}</p>
   <button type="button" className="mr-3 rounded-lg border px-4 py-2" onClick={goBack}>{t.back}</button>
   <button type="button" className="rounded-lg border px-4 py-2" onClick={()=>{setSessionCheckFailed(false);setSessionCheckAttempt(n=>n+1)}}>{L("Try again","Reintentar","Tentar novamente")}</button>
  </div>
 </div>;

 if(access==="loading")return <div className="fixed inset-0 grid place-items-center bg-background text-muted-foreground" role="status">{t.loading}</div>;
 if(access!=="approved")return <AccessGate t={t} status={access} busy={requesting} onRequest={requestAccess} onBack={goBack} />;
 if(panel&&isStaff)return <CommunityAdminPanel t={t} meId={me.id} isOwner={isOwner} onClose={()=>setPanel(false)} onChanged={()=>me&&loadGroups(me.id)} />;
 if(membersModal&&selected)return <MembersModal t={t} groupId={selected.id} mode={membersModal} canManage={canManageGroup(selected)} onClose={()=>setMembersModal(null)} onChanged={()=>me&&loadGroups(me.id)} />;

 const chatSearchTerm=chatSearch?normalizeCommunitySearch(csq):"";
 const chatMessages=msgs.filter(m=>!blocks.includes(m.sender_id)&&(!chatSearchTerm||(!m.deleted_at&&normalizeCommunitySearch(m.body||"").includes(chatSearchTerm))));
 if(selected&&info)return <div className="fixed inset-0 bg-background text-foreground overflow-y-auto" style={{paddingTop:"env(safe-area-inset-top)",paddingBottom:"env(safe-area-inset-bottom)"}}><header className="sticky top-0 z-20 h-16 bg-background border-b border-border px-3 flex items-center gap-3"><button onClick={()=>setInfo(false)} className="w-10 h-10 grid place-items-center"><ArrowLeft/></button><b className="flex-1">{t.info}</b>{canManageGroup(selected)&&<button onClick={()=>{setName(selected.name);setDesc(selected.description||"");setEdit(true)}} className="w-10 h-10 grid place-items-center"><Settings/></button>}</header><div className="p-6 text-center border-b border-border"><button onClick={()=>canManageGroup(selected)&&photo.current?.click()} className="relative w-28 h-28 rounded-full overflow-hidden bg-secondary">{selected.avatar?<img src={selected.avatar} alt="" className="w-full h-full object-cover"/>:<span className="w-full h-full grid place-items-center bg-[#5C061F]"><img src={brandLogo} alt="" className="h-full w-full rounded-full object-cover" /></span>}{canManageGroup(selected)&&<span className="absolute bottom-0 inset-x-0 bg-black/70 py-2 flex justify-center"><Camera className="w-5 h-5"/></span>}</button><input ref={photo} type="file" accept="image/*" className="hidden" onChange={e=>{changePhoto(e.target.files?.[0]);e.target.value=""}}/><h2 className="text-2xl font-black mt-4">{selected.name}</h2><button type="button" onClick={()=>setMembersModal("members")} className="mt-2 inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-border bg-secondary px-4 text-sm text-foreground active:bg-accent" aria-label={L("View group members","Ver miembros del grupo","Ver membros do grupo")}><Users className="h-4 w-4 text-[#E5BB70]"/>{memberCountLabel(selected.memberCount||0)}<ChevronRight className="h-4 w-4 text-muted-foreground"/></button>{selected.description&&<p className="mt-3 text-muted-foreground">{selected.description}</p>}</div><div className="m-4 rounded-2xl overflow-hidden border border-border bg-card"><button onClick={()=>setMuteSheet(true)} className="w-full h-14 px-4 flex items-center gap-3 border-b border-border">{muteActive(selected)?<BellOff/>:<Bell/>}<span className="flex-1 text-left">{muteActive(selected)?(selected.mutedUntil?`${mutedUntilLabel} ${new Date(selected.mutedUntil).toLocaleString()}`:t.unmute):muteForLabel}</span><ChevronRight/></button><button onClick={()=>memberUpdate({archived:!selected.archived})} className="w-full h-14 px-4 flex items-center gap-3"><FileText/><span className="flex-1 text-left">{selected.archived?unarchiveLabel:L("Archive","Archivar","Arquivar")}</span><ChevronRight/></button></div><div className="m-4 rounded-2xl overflow-hidden border border-border bg-card"><button onClick={()=>setMediaOpen(true)} className="w-full h-14 px-4 flex items-center gap-3 border-b border-border"><FileText/><span className="flex-1 text-left">{mediaSectionLabel}</span><ChevronRight/></button><button onClick={()=>{setInfo(false);setChatSearch(true);setCsq("")}} className="w-full h-14 px-4 flex items-center gap-3"><Search/><span className="flex-1 text-left">{searchMessagesLabel}</span><ChevronRight/></button></div>{mediaOpen&&<div className="fixed inset-0 z-[70] bg-black/85 flex items-end" onClick={()=>setMediaOpen(false)}><div onClick={e=>e.stopPropagation()} className="w-full max-h-[80vh] overflow-y-auto rounded-t-3xl bg-card border-t border-border p-4 pb-[max(20px,env(safe-area-inset-bottom))]"><div className="flex justify-between items-center mb-3"><b>{mediaSectionLabel}</b><button onClick={()=>setMediaOpen(false)} aria-label={t.cancel}><X/></button></div>{(()=>{const live=msgs.filter(m=>!m.deleted_at);const media=live.filter(m=>m.url&&(m.media_type==="image"||m.media_type==="video"));const docs=live.filter(m=>m.url&&(m.media_type==="document"||m.media_type==="audio"));const links=live.flatMap(m=>(m.body||"").match(/https?:\/\/\S+/g)||[]);if(!media.length&&!docs.length&&!links.length)return <p className="py-10 text-center text-sm text-zinc-500">{t.noResults}</p>;return <div className="space-y-4">{media.length>0&&<div className="grid grid-cols-3 gap-1.5">{media.map(m=>m.media_type==="image"?<img key={m.id} src={m.url} alt="" className="w-full aspect-square object-cover rounded-lg"/>:<video key={m.id} src={m.url} className="w-full aspect-square object-cover rounded-lg" muted playsInline/>)}</div>}{docs.map(m=><a key={m.id} href={m.url} target="_blank" rel="noreferrer" className="flex items-center gap-3 py-2.5 border-t border-border text-sm"><FileText className="w-4 h-4 text-[#E5BB70] shrink-0"/><span className="truncate">{m.media_type==="audio"?t.voiceMessage:t.document}</span></a>)}{links.map((u,i)=><a key={u+i} href={u} target="_blank" rel="noreferrer" className="flex items-center gap-3 py-2.5 border-t border-border text-sm text-[#E7BC7B]"><Link2 className="w-4 h-4 shrink-0"/><span className="truncate">{u}</span></a>)}</div>})()}</div></div>}<div className="m-4 rounded-2xl overflow-hidden border border-border bg-card"><button onClick={()=>setMembersModal("members")} className="w-full h-14 px-4 flex items-center gap-3 border-b border-border"><Users/><span className="flex-1 text-left">{t.currentMembers}</span><ChevronRight/></button><button onClick={()=>memberUpdate({favorite:!selected.favorite})} className="w-full h-14 px-4 flex items-center gap-3"><Star className={selected.favorite?"fill-current text-[#E5BB70]":"text-muted-foreground"}/><span className="flex-1 text-left">{selected.favorite?(lang==="es"?"Quitar de favoritos":lang==="pt"?"Remover dos favoritos":"Remove from favorites"):(lang==="es"?"Agregar a favoritos":lang==="pt"?"Adicionar aos favoritos":"Add to favorites")}</span><ChevronRight/></button></div>{canManageGroup(selected)&&<div className="m-4 rounded-2xl overflow-hidden border border-border bg-card"><button onClick={()=>setMembersModal("add")} className="w-full h-14 px-4 flex items-center gap-3 border-b border-border"><UserPlus/><span className="flex-1 text-left">{t.addMembers}</span><ChevronRight/></button><button onClick={()=>setMembersModal("admins")} className="w-full h-14 px-4 flex items-center gap-3"><ShieldCheck/><span className="flex-1 text-left">{t.admins}</span><ChevronRight/></button></div>}{canManageGroup(selected)&&<div className="m-4 rounded-2xl overflow-hidden border border-border bg-card"><button onClick={()=>void runInviteMutation("create")} disabled={inviteBusy||!!inviteLink} className="w-full h-14 px-4 flex items-center gap-3 disabled:opacity-60"><Link2/><span className="flex-1 text-left">{inviteLinkLabel}</span><ChevronRight/></button>{inviteLink&&<div className="px-4 pb-4 border-t border-border pt-3"><p className="text-xs text-muted-foreground break-all">{inviteLink}</p><div className="mt-3 flex gap-2"><button onClick={()=>shareInviteLink(inviteLink)} className="flex-1 h-11 rounded-xl bg-[#5C061F] text-[#FFE6B2] font-black flex items-center justify-center gap-2"><Copy className="w-4 h-4"/>{L("Copy / share","Copiar / compartir","Copiar / compartilhar")}</button><button type="button" onClick={()=>void openInviteQr(inviteLink)} className="h-11 rounded-xl border border-border bg-secondary px-3 font-semibold text-foreground">QR</button></div></div>}
 <button type="button" onClick={()=>setRevokeInviteFor(selected.id)} disabled={inviteBusy} className="w-full min-h-11 border-t border-border px-4 py-2 text-left text-sm font-semibold text-destructive disabled:opacity-60">
  {L("Revoke existing invite links","Revocar enlaces de invitación","Revogar links de convite")}
 </button></div>}{canManageGroup(selected)&&revokeInviteFor===selected.id&&<AlertDialog open onOpenChange={value=>{if(!value)setRevokeInviteFor(null)}}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{L("Revoke invitation link?","¿Revocar el enlace de invitación?","Revogar o link de convite?")}</AlertDialogTitle><AlertDialogDescription>{L("Existing links and their QR codes will stop working.","Los enlaces existentes y sus códigos QR dejarán de funcionar.","O link atual e o código QR deixarão de funcionar.")}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>{t.cancel}</AlertDialogCancel><button type="button" onClick={()=>void runInviteMutation("revoke")} disabled={inviteBusy} className="min-h-10 rounded-lg bg-destructive px-4 text-destructive-foreground">{L("Revoke","Revocar","Revogar")}</button></AlertDialogFooter></AlertDialogContent></AlertDialog>}{inviteLink&&inviteQr?.url===inviteLink&&<Dialog open onOpenChange={value=>{if(!value)setInviteQr(null)}}><DialogContent className="max-w-xs"><DialogTitle>{L("Invitation QR code","Código QR de invitación","Código QR do convite")}</DialogTitle><DialogDescription>{L("Scan with your phone camera to open the secure invitation.","Escanea con la cámara de tu teléfono para abrir la invitación segura.","Escaneie com a câmera do telefone para abrir o convite seguro.")}</DialogDescription><img src={inviteQr.image} width={260} height={260} className="mx-auto rounded-lg" alt={L("QR code for this group","Código QR de este grupo","Código QR deste grupo")}/></DialogContent></Dialog>}{muteSheet&&<div className="fixed inset-0 z-[62] bg-black/80 flex items-end" onClick={()=>setMuteSheet(false)}><div onClick={e=>e.stopPropagation()} className="w-full rounded-t-3xl bg-card border-t border-border p-5 pb-[max(20px,env(safe-area-inset-bottom))]"><div className="flex justify-between items-center mb-3"><b>{muteForLabel}</b><button onClick={()=>setMuteSheet(false)} aria-label={t.cancel}><X/></button></div><button onClick={()=>muteFor(8)} className="w-full py-3 px-2 text-left border-t border-border">{mute8hLabel}</button><button onClick={()=>muteFor(168)} className="w-full py-3 px-2 text-left border-t border-border">{mute1wLabel}</button><button onClick={()=>muteFor(null)} className="w-full py-3 px-2 text-left border-t border-border">{muteAlwaysLabel}</button><button onClick={()=>muteFor(0)} className="w-full py-3 px-2 text-left border-t border-border text-[#E7BC7B]">{t.unmute}</button></div></div>}<div className="m-4 rounded-2xl overflow-hidden border border-border bg-card"><button onClick={()=>setChatAppearanceOpen(true)} className="w-full h-14 px-4 flex items-center gap-3"><Settings className="text-[#E5BB70]"/><span className="flex-1 text-left">{L("Chat appearance","Apariencia del chat","Aparência do chat")}</span><ChevronRight/></button></div>{chatAppearanceOpen&&me&&<ChatAppearanceModal uid={me.id} groupId={selected.id} language={lang} onClose={()=>setChatAppearanceOpen(false)} onChange={setChatPrefs}/>} <div className="m-4 rounded-2xl overflow-hidden border border-border bg-card"><button onClick={()=>setSafety(true)} className="w-full h-14 px-4 flex items-center gap-3"><ShieldCheck className="text-[#E5BB70]"/><span className="flex-1 text-left">{L("Community rules & safety","Reglas y seguridad de la Comunidad","Regras e segurança da Comunidade")}</span><ChevronRight/></button></div>{safety&&<SafetyRulesModal lang={lang} onClose={()=>setSafety(false)}/>}<div className="m-4 rounded-2xl border border-border bg-card"><button onClick={()=>setConfirmLeave(true)} className="w-full h-14 px-4 flex items-center gap-3 text-red-400"><LogOut/><span>{t.exit}</span></button>{canDeleteGroup(selected)&&<button onClick={()=>setConfirmDelGroup(true)} className="w-full h-14 px-4 flex items-center gap-3 text-red-400 border-t border-border"><Trash2/><span>{t.deleteGroup}</span></button>}</div>{confirmLeave&&<div className="fixed inset-0 z-[61] bg-black/80 grid place-items-center px-8" onClick={()=>setConfirmLeave(false)}><div onClick={e=>e.stopPropagation()} className="w-full max-w-sm rounded-3xl bg-card border border-border p-6"><b className="text-lg">{t.exit}</b><p className="mt-2 text-sm text-muted-foreground">{leaveConfirmBody}</p><div className="mt-6 flex gap-3"><button onClick={()=>setConfirmLeave(false)} className="flex-1 h-12 rounded-2xl bg-secondary">{t.cancel}</button><button onClick={leave} className="flex-1 h-12 rounded-2xl bg-red-500 text-black font-black">{t.exit}</button></div></div></div>}{confirmDelGroup&&<div className="fixed inset-0 z-[60] bg-black/80 grid place-items-center px-8" onClick={()=>setConfirmDelGroup(false)}><div onClick={e=>e.stopPropagation()} className="w-full max-w-sm rounded-3xl bg-card border border-border p-6"><b className="text-lg">{t.deleteGroup}</b><p className="mt-2 text-sm text-muted-foreground">{t.deleteGroupBody}</p><div className="mt-6 flex gap-3"><button onClick={()=>setConfirmDelGroup(false)} className="flex-1 h-12 rounded-2xl bg-secondary">{t.cancel}</button><button onClick={deleteGroupNow} className="flex-1 h-12 rounded-2xl bg-red-500 text-black font-black">{t.delete}</button></div></div></div>}{edit&&<div className="fixed inset-0 z-50 bg-black/70 flex items-end"><div className="w-full rounded-t-3xl bg-card p-5 pb-[max(20px,env(safe-area-inset-bottom))]"><div className="flex justify-between"><b>{t.edit}</b><button onClick={()=>setEdit(false)}><X/></button></div><button onClick={()=>photo.current?.click()} className="mt-5 w-full h-12 rounded-xl bg-secondary border border-border flex items-center justify-center gap-2 text-sm font-bold"><Camera className="w-4 h-4"/>{lang==="es"?"Cambiar foto del grupo":lang==="pt"?"Alterar foto do grupo":"Change group photo"}</button><input value={name} onChange={e=>setName(e.target.value)} className="mt-5 w-full h-12 bg-secondary rounded-xl px-3"/><textarea value={desc} onChange={e=>setDesc(e.target.value)} placeholder={t.desc} className="mt-3 w-full bg-secondary rounded-xl p-3" rows={4}/><button onClick={saveGroup} className="mt-4 w-full h-12 rounded-xl bg-[#5C061F] text-[#FFE6B2] font-black">{t.save}</button>{canDeleteGroup(selected)&&<button onClick={()=>{setEdit(false);setConfirmDelGroup(true)}} className="mt-3 w-full h-12 rounded-xl border border-red-500/40 bg-red-500/10 text-red-400 font-bold flex items-center justify-center gap-2"><Trash2 className="w-5 h-5"/>{t.deleteGroup}</button>}</div></div>}</div>;

 if(selected)return <div className="fixed inset-0 flex flex-col bg-background text-foreground" style={{paddingTop:"env(safe-area-inset-top)"}}>
  <header className="shrink-0 min-h-16 px-2 bg-background text-foreground border-b border-border flex items-center gap-2 backdrop-blur"><button onClick={()=>{setSelected(null);if(me)loadGroups(me.id)}} aria-label={t.back} className="w-11 h-11 grid place-items-center"><ArrowLeft className="h-5 w-5"/></button><button onClick={()=>setInfo(true)} className="flex-1 min-w-0 flex items-center gap-2.5 text-left">{selected.avatar?<img src={selected.avatar} alt="" className="w-11 h-11 rounded-full object-cover ring-1 ring-white/10"/>:<span className="w-11 h-11 shrink-0 rounded-full border border-[#E5BB70]/45 bg-[#5C061F] grid place-items-center"><img src={brandLogo} alt="" className="h-full w-full rounded-full object-cover" /></span>}<div className="min-w-0"><b className="block truncate text-[15px] leading-tight">{selected.name}</b><span className="block truncate text-xs text-muted-foreground">{memberCountLabel(selected.memberCount ?? members.length)}</span></div></button>
  {canManageGroup(selected) && <button type="button" onClick={() => { setPrayerInvitees([]); setGroupCallPrompt(true); }}
   aria-label={L("Group prayer", "Oración del grupo", "Oração do grupo")}
   className="grid size-11 shrink-0 place-items-center text-[#A8782D] dark:text-[#E5BB70]">
   <Phone className="size-5" aria-hidden="true" />
  </button>}
  {canManageGroup(selected)&&<button type="button" onClick={()=>{setInfo(true);setMembersModal("add");}} className="grid size-11 shrink-0 place-items-center text-foreground" aria-label={t.addMembers}><UserPlus className="size-5" aria-hidden="true"/></button>}
  <button onClick={()=>setInfo(true)} aria-label={t.info} className="w-11 h-11 grid place-items-center"><MoreHorizontal className="w-5 h-5"/></button></header>
  <AlertDialog open={groupCallPrompt} onOpenChange={setGroupCallPrompt}>
   <AlertDialogContent className="z-[190]">
    <AlertDialogHeader>
     <AlertDialogTitle>{selected.name}</AlertDialogTitle>
     <AlertDialogDescription>{L("Open the prayer room for this group?", "¿Abrir la sala de oración de este grupo?", "Abrir a sala de oração deste grupo?")}</AlertDialogDescription>
    </AlertDialogHeader>
    {members.some(person => person.id !== me?.id) && <details className="rounded-xl border border-border text-foreground">
     <summary className="cursor-pointer px-3 py-3 text-sm font-medium">{L("Choose people to notify","Elegir a quién avisar","Escolher quem avisar")}</summary>
     <fieldset className="max-h-44 overflow-y-auto px-3" aria-label={L("Group members","Miembros del grupo","Membros do grupo")}>
      {members.filter(person => person.id !== me?.id).map(person => <label key={person.id} className="flex min-h-10 items-center gap-2 text-sm">
       <input type="checkbox" checked={prayerInvitees.includes(person.id)} onChange={event => {
        const checked=event.currentTarget.checked;
        setPrayerInvitees(ids=>checked?[...new Set([...ids,person.id])]:ids.filter(id=>id!==person.id));
       }}/>{person.name}
      </label>)}
     </fieldset>
    </details>}
    <AlertDialogFooter>
     <AlertDialogCancel>{t.cancel}</AlertDialogCancel>
     <AlertDialogAction onClick={() => {
      if(me?.id&&canManageGroup(selected))openCall({
       groupId:selected.id,name:selected.name,userId:me.id,userName:me.name||t.member,
       userAvatar:me.avatar,language:lang,notifyOnStart:false,
      });
     }}>{L("Open without alerts","Abrir sin avisar","Abrir sem avisar")}</AlertDialogAction>
     <AlertDialogAction onClick={event=>{
      if(!me?.id||!canManageGroup(selected))return;
      const eligible=new Set(members.filter(person=>person.id!==me.id).map(person=>person.id));
      const targets=[...new Set(prayerInvitees)].filter(id=>eligible.has(id));
      if(prayerInvitees.length&&!targets.length){event.preventDefault();toast(actionFailedLabel);return;}
      openCall({groupId:selected.id,name:selected.name,userId:me.id,userName:me.name||t.member,
       userAvatar:me.avatar,language:lang,notifyOnStart:true,inviteUserIds:targets.length?targets:undefined});
     }}>{prayerInvitees.length?L("Notify selected","Avisar a seleccionados","Avisar selecionados"):L("Notify this group","Avisar a este grupo","Avisar este grupo")}</AlertDialogAction>
    </AlertDialogFooter>
   </AlertDialogContent>
  </AlertDialog>
  <div ref={setMinimizedCallHost} className="shrink-0 empty:hidden" />
 {selected.id !== activeRoomId && me?.id && (groupPrayerActivity[selected.id]?.length ?? 0) > 0
  ? <LivePrayerPreview key={selected.id} people={groupPrayerActivity[selected.id]} profiles={members} name={selected.name} L={L}
    onJoin={() => openCall({ groupId:selected.id, name:selected.name, userId:me.id, userName:me.name||t.member, userAvatar:me.avatar, language:lang, notifyOnStart:false })} />
  : livePrayerInvite}

  {chatSearch&&<div className="shrink-0 border-b border-border bg-background px-3 py-2"><div className="h-11 rounded-xl bg-secondary text-foreground border border-border px-3 flex items-center gap-2"><Search className="w-4 h-4 text-zinc-500"/><input autoFocus value={csq} onChange={e=>setCsq(e.target.value)} placeholder={searchMessagesLabel} className="flex-1 bg-transparent outline-none text-sm min-w-0"/><button onClick={()=>{setChatSearch(false);setCsq("")}} aria-label={t.cancel}><X className="w-4 h-4"/></button></div></div>}
  {pinned.length>0&&<div className="shrink-0 px-3 py-2 bg-zinc-950 border-b border-white/10 space-y-1.5">{pinned.slice(0,3).map(p=><div key={p.id} className="flex items-center gap-2"><button onClick={()=>jumpToMsg(p.id)} className="flex-1 min-w-0 flex items-center gap-2 text-left"><Pin className="w-4 h-4 text-[#E5BB70] shrink-0"/><span className="flex-1 min-w-0 truncate text-xs"><b className="text-[#E7BC7B]">{pinnedLabel}</b> <span className="text-zinc-300">{replyPreview(p)}</span></span></button>{canManageGroup(selected)&&<button onClick={()=>togglePin(p)} aria-label={unpinLabel} className="w-7 h-7 rounded-full bg-zinc-900 grid place-items-center shrink-0"><PinOff className="w-3.5 h-3.5 text-zinc-400"/></button>}</div>)}</div>}
  <main className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 pt-3 pb-6 space-y-3.5" style={chatBackgroundStyle}>
    {chatSearch&&chatSearchTerm&&chatMessages.length===0&&<p role="status" className="py-7 text-center text-sm text-muted-foreground">{L("No matching messages in this chat.","No hay mensajes que coincidan en este chat.","Nenhuma mensagem correspondente nesta conversa.")}</p>}
    {chatMessages.map((m,mi,arr)=>{
     const s=senders[m.sender_id]||(m.sender_id===me?.id?{name:me?.name,avatar:me?.avatar}:undefined);
    const time=new Date(m.created_at).toLocaleTimeString([],{hour:"numeric",minute:"2-digit"});
    const canDeleteMessage=m.sender_id===me?.id||canManageGroup(selected);
    const parent=m.reply_to?msgs.find(x=>x.id===m.reply_to):undefined;
    if(m.deleted_at)return null;
    const dayOf=(v:string)=>new Date(v).toDateString();
    const prevVisible=arr.slice(0,mi).reverse().find(x=>!x.deleted_at);
    const showDay=!prevVisible||dayOf(prevVisible.created_at)!==dayOf(m.created_at);
    const today=new Date().toDateString();
    const yest=new Date(Date.now()-86400000).toDateString();
    const msgDate=new Date(m.created_at);
    const diffDays=Math.floor((new Date(today).getTime()-new Date(dayOf(m.created_at)).getTime())/86400000);
    const sameYear=msgDate.getFullYear()===new Date().getFullYear();
    const dayLabel=dayOf(m.created_at)===today?todayLabel:dayOf(m.created_at)===yest?yesterdayLabel:diffDays>=0&&diffDays<7?msgDate.toLocaleDateString(locale,{weekday:"long"}):msgDate.toLocaleDateString(locale,{weekday:"short",day:"numeric",month:"short",...(sameYear?{}:{year:"numeric"})});
    return <React.Fragment key={m.id}>
    {showDay&&<div className="flex justify-center py-2.5"><span className="rounded-full border border-white/10 bg-zinc-950 px-3 py-1 text-xs font-medium text-zinc-300">{dayLabel}</span></div>}
    <div ref={el=>{msgRefs.current[m.id]=el}} className={`relative flex mb-1.5 ${m.mine?"justify-end":"justify-start"} ${reactBar?.id===m.id?"z-40 scale-[1.015] drop-shadow-[0_12px_22px_rgba(0,0,0,0.35)]":""} ${highlightMsg===m.id?"rounded-2xl ring-2 ring-[#E5BB70]/70":""}`}>
      {swipeVisual?.id===m.id&&<div aria-hidden="true" className={`absolute top-1/2 flex h-9 items-center gap-1.5 rounded-full border border-white/10 bg-zinc-950 px-2.5 text-[#E5BB70] shadow-sm ${swipeVisual.offset<0?"right-1":"left-1"}`} style={{opacity:Math.min(1,Math.abs(swipeVisual.offset)/24),transform:`translateY(-50%) scale(${Math.min(1,0.86+Math.abs(swipeVisual.offset)/160)})`}}>{swipeVisual.offset<0?<Info className="h-4 w-4"/>:<CornerUpLeft className="h-4 w-4"/>}<span className="text-xs font-semibold">{swipeVisual.offset<0?t.info:t.reply}</span></div>}
     {!m.mine&&m.media_type!=="audio"&&<div className="mr-2 mt-1 flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full border border-white/10 bg-[#5C061F] text-xs font-semibold text-[#EAC77D]" aria-label={s?.name||t.member}>
      {s?.avatar?<img src={s.avatar} alt="" className="h-full w-full object-cover" loading="lazy"/>:(s?.name||t.member).trim().charAt(0).toUpperCase()}
     </div>}
     <div
      onContextMenu={e=>{e.preventDefault();placeReactionMenu(e.currentTarget);setReactBar(m)}}
        onClickCapture={event=>{if(suppressSwipeClick.current===m.id){event.preventDefault();event.stopPropagation();suppressSwipeClick.current=null}}}
       onPointerDown={event=>beginMessageGesture(event,m)}
       onPointerMove={event=>moveMessageGesture(event,m)}
       onPointerUp={event=>endMessageGesture(event,m)}
       onPointerCancel={cancelMessageGesture}
       style={{WebkitTouchCallout:"none",WebkitUserSelect:reactBar?.id===m.id?"none":undefined,touchAction:"pan-y",backgroundColor:m.mine?(chatPrefs.bubble==="#ff6a00"?"#5C061F":chatPrefs.bubble):undefined,transform:swipeVisual?.id===m.id?`translateX(${swipeVisual.offset}px)`:"translateX(0)",transition:swipeVisual?.id===m.id?"none":"transform 180ms ease-out"}}
      className={`group relative ${m.media_type==="audio"?"w-[min(76vw,310px)] max-w-[calc(100vw-68px)]":!m.mine?"max-w-[calc(86%-2.5rem)]":"max-w-[86%]"} select-none shadow-sm ${m.media_type==="audio"?`px-2.5 py-2 border border-slate-300/80 bg-gradient-to-br from-[#F2F4F7] to-[#C9CED6] text-slate-900 ${m.mine?"rounded-2xl rounded-tr-md":"rounded-2xl rounded-tl-md"}`:`px-3 py-2.5 ${m.mine?"rounded-2xl rounded-tr-md bg-[#5C061F] text-[#FFF4DE]":"rounded-2xl rounded-tl-md border border-[#D2AA67]/20 bg-[#211820] text-[#F8F4EE]"}`}`}
     >
      {reactBar?.id===m.id&&<div className={`absolute ${reactionPlacement.toolbarBelow?"top-full mt-2":"-top-14"} z-40 ${m.mine?"right-0":"left-0"} flex w-max max-w-[calc(100vw-24px)] items-center gap-0.5 overflow-x-auto overscroll-contain rounded-full bg-black border border-[#E5BB70]/40 shadow-xl shadow-black/60 px-1 py-1`}>
       {EMOJIS.map(e=><button key={e} aria-label={`React ${e}`} data-message-gesture-ignore onPointerDown={ev=>ev.stopPropagation()} onClick={ev=>{ev.stopPropagation();react(m,e)}} className={`w-9 h-11 shrink-0 rounded-full text-lg grid place-items-center active:scale-95 transition-transform ${(reactions[m.id]||[]).some(r=>r.user_id===me?.id&&r.emoji===e)?"bg-[#5C061F]/25":""}`}>{e}</button>)}
       <button data-message-gesture-ignore onPointerDown={ev=>ev.stopPropagation()} onClick={ev=>{ev.stopPropagation();setReactBar(null);setEmojiPicker(m)}} aria-label={emojiTitle} className="w-9 h-11 shrink-0 rounded-full bg-zinc-900 border border-white/10 grid place-items-center text-[#E5BB70] active:scale-95 transition-transform"><Plus className="w-4 h-4"/></button>
      </div>}
      {reactBar?.id===m.id&&<div className={`absolute ${reactionPlacement.toolbarBelow?"bottom-full mb-2":reactionPlacement.actionsAbove?"bottom-full mb-[72px]":"top-full mt-2"} z-40 ${m.mine?"right-0":"left-0"} flex min-w-[210px] max-w-[calc(100vw-24px)] flex-col overflow-hidden rounded-2xl border border-[#E5BB70]/25 bg-black text-[#F8F4EE] shadow-2xl shadow-black/60`}>
       <button data-message-gesture-ignore onPointerDown={ev=>ev.stopPropagation()} onClick={ev=>{ev.stopPropagation();setReplyTo(m);setReactBar(null)}} className="flex min-h-11 items-center gap-3 px-4 text-left text-sm active:bg-white/10"><CornerUpLeft className="h-4 w-4 text-[#E5BB70]"/>{t.reply}</button>
       <button data-message-gesture-ignore onPointerDown={ev=>ev.stopPropagation()} onClick={ev=>{ev.stopPropagation();setReactBar(null);forwardMsg(m)}} className="flex min-h-11 items-center gap-3 border-t border-white/10 px-4 text-left text-sm active:bg-white/10"><Send className="h-4 w-4 text-[#E5BB70]"/>{forwardLabel}</button>
       <button data-message-gesture-ignore onPointerDown={ev=>ev.stopPropagation()} onClick={ev=>{ev.stopPropagation();setReactBar(null);setMenu(m)}} className="flex min-h-11 items-center gap-3 border-t border-white/10 px-4 text-left text-sm active:bg-white/10"><MoreHorizontal className="h-4 w-4 text-[#E5BB70]"/>{t.options}</button>
      </div>}
      {<div className={`min-h-7 pr-10 text-[11px] font-bold mb-1 ${m.media_type==="audio"?"text-slate-800":m.mine?"text-[#F4D7A1]":"text-[#E7BD73]"}`}>{m.mine?(me?.name||t.you):(s?.name||t.member)}</div>}
      {(reactions[m.id]||[]).length>0&&<div className="absolute -bottom-3 right-2 z-10 flex justify-end">{(reactions[m.id]||[]).length>0&&<button data-message-gesture-ignore onClick={ev=>{ev.stopPropagation();openReactionDetails(m)}} aria-label={t.reactions} className="inline-flex min-h-6 max-w-full items-center gap-1 rounded-full border border-[#D5B574]/70 bg-[#22212A] px-2 py-0.5 text-[12px] text-[#F6D89B] shadow-sm">
       {Array.from(new Set((reactions[m.id]||[]).map(r=>r.emoji))).slice(0,3).map(e=><span key={e}>{e}</span>)}
       {(reactions[m.id]||[]).length>1&&<span className="text-[11px] text-zinc-300">{(reactions[m.id]||[]).length}</span>}
      </button>}</div>}
      {m.reply_to&&<div className={`mb-1 rounded-lg px-2 py-1 text-[11px] border-l-2 ${m.mine?"bg-black/20 border-slate-300/60 text-slate-100":"bg-black/30 border-slate-400 text-zinc-300"}`}><b>{parent?(senders[parent.sender_id]?.name||t.member):t.reply}</b><div className="truncate">{parent?(parent.deleted_at?t.messageDeleted:replyPreview(parent)):L("Original message unavailable","Mensaje original no disponible","Mensagem original indisponível")}</div></div>}
      {m.pinned_at&&<div className={`flex items-center gap-1 text-[10px] mb-0.5 ${m.mine?"text-[#FFE7BC]/70":"text-[#E7BD73]"}`}><Pin className="w-3 h-3"/>{pinnedLabel}</div>}
       {m.body&&<p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-[15px] leading-[1.45]">{renderBody(m.body)}</p>}
       {m.media_type==="image"&&m.url&&<img src={m.url} alt="" draggable={false} onClick={()=>setImageViewer({url:m.url!,title:m.mine?(me?.name||t.you):(s?.name||t.member)})} onContextMenu={e=>e.preventDefault()} className="max-h-80 rounded-xl object-cover select-none cursor-zoom-in"/>}
       {m.media_type==="video"&&m.url&&<video src={m.url} controls playsInline preload="metadata" className="max-h-80 rounded-xl"/>}
      {m.media_type==="audio"&&m.url&&(starredIds.has(m.id)||m.starred)&&<div className="flex justify-end -mt-1 mb-1"><Star className="w-3 h-3 fill-current text-[#E5BB70]"/></div>}
        {m.media_type==="audio"&&m.url&&<AudioBubble url={m.url} mine={m.mine} avatar={s?.avatar||(m.mine?me?.avatar:undefined)} name={s?.name||(m.mine?me?.name:undefined)} time={time} errorLabel={t.audioError} downloadLabel={t.download} resolve={()=>signed(m.media_url)} onPlayed={()=>reportAudioPlayed(m)} status={m.mine?messageStatus(m):undefined} seekLabel={audioPositionLabel} playLabel={playAudioLabel} pauseLabel={pauseAudioLabel}/>} 
      {m.media_type==="document"&&m.url&&<a href={m.url} target="_blank" rel="noreferrer" className="underline">{t.document}</a>}
        {m.media_type!=="audio"&&<div className="mt-1.5 flex items-center justify-end gap-1 text-xs tabular-nums">{(starredIds.has(m.id)||m.starred)&&<Star className="mr-1 h-3 w-3 fill-current text-primary"/>}<time className="opacity-75">{time}</time>{m.mine&&messageStatusIcon(m)}</div>}

      <button type="button" data-message-gesture-ignore aria-label={t.options}
       onClick={event => { event.stopPropagation(); setReactBar(null); setMenu(m); }}
       className="absolute right-1 top-0 grid h-11 w-11 place-items-center rounded-full text-current active:bg-black/15">
       <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
      </button>
      {canDeleteMessage&&m.media_type==="audio"&&m.starred&&<Star className="absolute -top-2 -right-2 w-3 h-3 text-[#E5BB70] fill-current"/>}
     </div>
    </div>
    </React.Fragment>;
   })}
   <div ref={end} className="h-4" aria-hidden="true"/>
  </main>
  {Object.keys(typing).length>0&&<div className="shrink-0 px-4 pb-1 text-[11px] text-[#E7BC7B]">{Object.keys(typing).length===1?`${Object.values(typing)[0].name||t.member} ${typingLabel}`:typingManyLabel}</div>}
  <div className="shrink-0 border-t border-border bg-background text-foreground px-2 pt-2 pb-[max(8px,env(safe-area-inset-bottom))]">
   {mentionOptions.length>0&&<div className="mb-2 rounded-2xl bg-card border border-border overflow-hidden">{mentionOptions.map(p=><button key={p.id} onClick={()=>pickMention(p)} className="w-full px-3 py-2.5 flex items-center gap-2 text-left border-b border-border last:border-0"><span className="w-7 h-7 rounded-full bg-secondary grid place-items-center text-[#E5BB70] text-xs font-black overflow-hidden">{p.avatar?<img src={p.avatar} alt="" className="w-full h-full object-cover"/>:p.name[0]?.toUpperCase()}</span><span className="text-sm truncate">{p.name}</span></button>)}</div>}
   {replyTo&&!rec&&<div className="mb-2 flex items-center gap-2 rounded-xl bg-secondary border-l-2 border-[#E5BB70] px-3 py-2 text-xs"><CornerUpLeft className="w-4 h-4 text-[#E5BB70] shrink-0"/><div className="flex-1 min-w-0"><b className="text-[#E5BB70]">{t.replying} {replyTo.mine?t.you:senders[replyTo.sender_id]?.name||""}</b><div className="truncate text-muted-foreground">{replyPreview(replyTo)}</div></div><button onClick={()=>setReplyTo(null)} aria-label={t.cancel}><X className="w-4 h-4"/></button></div>}
   {rec?<VoiceRecorder t={t} onSend={upload} onClose={()=>setRec(false)}/>:
   <div className="flex gap-2">
    <button onClick={()=>file.current?.click()} className="w-11 h-11 rounded-full bg-secondary grid place-items-center"><Paperclip/></button>
    <input ref={file} type="file" className="hidden" accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.txt" onChange={e=>{upload(e.target.files?.[0]);e.target.value=""}}/>
    <div className="flex-1 bg-secondary rounded-full px-4 flex items-center gap-2 min-w-0"><input maxLength={10000} value={draft} onChange={e=>onDraftChange(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&!e.nativeEvent.isComposing){e.preventDefault();setMentionQuery(null);void send()}}} placeholder={t.type} className="flex-1 bg-transparent outline-none min-w-0"/><button onClick={()=>file.current?.click()} aria-label={t.media}><Camera className="w-5 h-5"/></button></div>
    {draft.trim()?<button onClick={()=>void send()} disabled={sending} aria-label={t.send} className="w-11 h-11 rounded-full bg-[#E5BB70] text-[#21101A] border border-[#FFF1C9]/70 grid place-items-center"><Send/></button>:<button onClick={()=>setRec(true)} aria-label={t.voiceMessage} className="w-11 h-11 rounded-full bg-[#E5BB70] text-[#21101A] border border-[#FFF1C9]/70 shadow-md shadow-black/30 grid place-items-center focus-visible:ring-2 focus-visible:ring-white active:scale-95 transition-transform"><Mic className="w-5 h-5"/></button>}
   </div>}
  </div>
  {flash&&<div className="fixed bottom-28 left-1/2 -translate-x-1/2 z-[60] rounded-full bg-secondary border border-border px-4 py-2 text-sm">{flash}</div>}
  {menu&&<div className="fixed inset-0 z-50 bg-black/70 flex items-end" onClick={()=>setMenu(null)}><div onClick={e=>e.stopPropagation()} className="w-full max-h-[min(82dvh,760px)] overflow-y-auto overscroll-contain rounded-t-3xl border-t border-[#B68749]/25 bg-[#120D12] p-4 pb-[max(20px,env(safe-area-inset-bottom))] shadow-2xl">
   <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/20" aria-hidden="true"/><div className="flex justify-between items-center mb-3"><b className="text-lg">{t.options}</b><button onClick={()=>setMenu(null)} aria-label={t.cancel} className="grid h-10 w-10 place-items-center rounded-full bg-white/5"><X className="h-5 w-5"/></button></div>
   <div className="flex gap-2 pb-3 overflow-x-auto overscroll-x-contain">{EMOJIS.map(e=><button key={e} onClick={()=>react(menu,e)} className={`w-11 h-11 shrink-0 rounded-full border text-xl grid place-items-center ${(reactions[menu.id]||[]).some(r=>r.user_id===me?.id&&r.emoji===e)?"bg-[#5C061F] border-[#D3AA67]":"bg-zinc-900 border-white/10"}`}>{e}</button>)}<button onClick={()=>{const mm=menu;setMenu(null);setEmojiPicker(mm)}} aria-label={emojiTitle} className="w-11 h-11 shrink-0 rounded-full bg-zinc-900 border border-white/10 text-[#D3AA67] grid place-items-center"><Plus className="w-5 h-5"/></button></div>
   <button onClick={()=>{setReplyTo(menu);setMenu(null)}} className="w-full h-13 py-3 px-2 flex items-center gap-3 border-t border-white/5"><CornerUpLeft className="w-5 h-5 text-[#E5BB70]"/><span>{t.reply}</span></button>
   {menu.mine&&<button onClick={()=>openMessageInfo(menu)} className="w-full py-3 px-2 flex items-center gap-3 border-t border-white/5"><Info className="w-5 h-5 text-[#E5BB70]"/><span>{messageInfoLabel}</span></button>}
   {canManageGroup(selected)&&<button onClick={()=>togglePin(menu)} className="w-full py-3 px-2 flex items-center gap-3 border-t border-white/5">{menu.pinned_at?<PinOff className="w-5 h-5 text-[#E5BB70]"/>:<Pin className="w-5 h-5 text-[#E5BB70]"/>}<span>{menu.pinned_at?unpinLabel:pinLabel}</span></button>}
   <button onClick={()=>copyMsg(menu)} className="w-full py-3 px-2 flex items-center gap-3 border-t border-white/5"><Copy className="w-5 h-5 text-[#E5BB70]"/><span>{copyLabel}</span></button><button onClick={()=>forwardMsg(menu)} className="w-full py-3 px-2 flex items-center gap-3 border-t border-white/5"><Send className="w-5 h-5 text-[#E5BB70]"/><span>{forwardLabel}</span></button><button onClick={()=>toggleStar(menu)} className="w-full py-3 px-2 flex items-center gap-3 border-t border-white/5"><Star className={`w-5 h-5 text-[#E5BB70]${starredIds.has(menu.id)?" fill-current":""}`}/><span>{starredIds.has(menu.id)?unstarLabel:starLabel}</span></button>
   {menu.sender_id!==me?.id&&<button onClick={()=>{const mm=menu;setMenu(null);setReportFor(mm)}} className="w-full py-3 px-2 flex items-center gap-3 border-t border-white/5"><Flag className="w-5 h-5 text-[#E5BB70]"/><span>{t.report}</span></button>}
   {menu.sender_id!==me?.id&&<button onClick={()=>{const mm=menu;setMenu(null);setBlockFor(mm)}} className="w-full py-3 px-2 flex items-center gap-3 border-t border-white/5 text-red-400"><Ban className="w-5 h-5"/><span>{t.block}</span></button>}
   {(menu.sender_id===me?.id||canManageGroup(selected))&&<button onClick={()=>{setConfirmDel(menu);setMenu(null)}} className="w-full py-3 px-2 flex items-center gap-3 border-t border-white/5 text-red-400"><Trash2 className="w-5 h-5"/><span>{t.deleteMsg}</span></button>}
  </div></div>}
    {messageInfo&&<div className="fixed inset-0 z-[70] overflow-y-auto bg-background text-foreground" style={{paddingTop:"env(safe-area-inset-top)",paddingBottom:"env(safe-area-inset-bottom)"}}>
     <header className="sticky top-0 z-20 flex h-14 items-center border-b border-[#BA9259]/20 bg-background/95 px-2 backdrop-blur"><button onClick={()=>setMessageInfo(null)} aria-label={t.back} className="grid h-11 w-11 place-items-center"><ArrowLeft className="h-5 w-5"/></button><b className="flex-1 pr-11 text-center text-[17px]">{messageInfoLabel}</b></header>
     <div className="mx-auto max-w-xl px-4 pb-8 pt-6">
      <div className={`flex pb-6 ${messageInfo.sender_id===me?.id?"justify-end":"justify-start"}`}>
       <div className={`max-w-[88%] rounded-2xl px-3 py-2.5 shadow-sm ${messageInfo.sender_id===me?.id?"rounded-tr-md text-white":"rounded-tl-md bg-zinc-900 text-zinc-100"}`} style={messageInfo.sender_id===me?.id?{backgroundColor:chatPrefs.bubble}:undefined}>
        {messageInfo.sender_id!==me?.id&&<p className="mb-1 text-xs font-semibold text-[#E8BD74]">{senders[messageInfo.sender_id]?.name||t.member}</p>}
        {messageInfo.body&&<p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-[15px] leading-[1.45]">{renderBody(messageInfo.body)}</p>}
        {messageInfo.media_type==="image"&&messageInfo.url&&<img src={messageInfo.url} alt="" onClick={()=>setImageViewer({url:messageInfo.url!,title:messageInfo.sender_id===me?.id?(me?.name||t.you):(senders[messageInfo.sender_id]?.name||t.member)})} className="max-h-64 rounded-xl object-cover cursor-zoom-in"/>}
        {messageInfo.media_type==="video"&&messageInfo.url&&<video src={messageInfo.url} controls playsInline preload="metadata" className="max-h-64 rounded-xl"/>}
        {messageInfo.media_type==="document"&&messageInfo.url&&<a href={messageInfo.url} target="_blank" rel="noreferrer" className="flex items-center gap-2 py-2 text-sm font-semibold"><FileText className="h-5 w-5"/><span>{t.document}</span></a>}
        {messageInfo.media_type==="audio"&&messageInfo.url&&<AudioBubble url={messageInfo.url} mine={messageInfo.sender_id===me?.id} avatar={senders[messageInfo.sender_id]?.avatar||(messageInfo.sender_id===me?.id?me?.avatar:undefined)} name={senders[messageInfo.sender_id]?.name||(messageInfo.sender_id===me?.id?me?.name:t.member)} time={new Date(messageInfo.created_at).toLocaleTimeString(locale,{hour:"numeric",minute:"2-digit"})} errorLabel={t.audioError} downloadLabel={t.download} resolve={()=>signed(messageInfo.media_url)} status={messageInfo.sender_id===me?.id?messageStatus(messageInfo):undefined} seekLabel={audioPositionLabel} playLabel={playAudioLabel} pauseLabel={pauseAudioLabel}/>} 
        {messageInfo.media_type!=="audio"&&<div className="mt-1.5 flex items-center justify-end gap-1 text-xs tabular-nums opacity-70"><time>{new Date(messageInfo.created_at).toLocaleTimeString(locale,{hour:"numeric",minute:"2-digit"})}</time>{messageStatusIcon(messageInfo)}</div>}
      </div>
     </div>
      <div className="overflow-hidden rounded-2xl border border-[#BA9259]/20 bg-card shadow-sm">
       <div className="flex items-center gap-3 px-4 py-3.5"><span className="grid h-8 w-8 place-items-center rounded-full bg-muted"><Check className="h-4 w-4 text-muted-foreground"/></span><span className="flex-1 text-sm font-semibold">{sentLabel}</span><div className="text-right text-sm tabular-nums text-muted-foreground"><div>{new Date(messageInfo.created_at).toLocaleTimeString(locale,{hour:"numeric",minute:"2-digit"})}</div><div className="text-xs">{new Date(messageInfo.created_at).toLocaleDateString(locale)}</div></div></div>
       {messageInfoBusy?<div className="border-t border-border px-4 py-5 text-sm text-muted-foreground">{t.loading}</div>:messageInfoMembers.length===0?<div className="border-t border-border px-4 py-5 text-center text-sm text-muted-foreground">{noOtherRecipientsLabel}</div>:<>
        <section className="border-t border-border"><div className="flex items-center gap-3 px-4 py-3.5"><span className="grid h-8 w-8 place-items-center rounded-full bg-sky-500/10"><CheckCheck className="h-4 w-4 text-sky-600"/></span><span className="text-sm font-semibold">{readByLabel}</span></div>{receiptRows(messageInfoReads,"read_at")}</section>
        <section className="border-t border-border"><div className="flex items-center gap-3 px-4 py-3.5"><span className="grid h-8 w-8 place-items-center rounded-full bg-muted"><CheckCheck className="h-4 w-4 text-muted-foreground"/></span><span className="text-sm font-semibold">{deliveredToLabel}</span></div>{receiptRows(messageInfoDeliveries,"delivered_at")}</section>
        {messageInfo.media_type==="audio"&&<section className="border-t border-border"><div className="flex items-center gap-3 px-4 py-3.5"><span className="grid h-8 w-8 place-items-center rounded-full bg-primary/10"><Mic className="h-4 w-4 text-primary"/></span><span className="text-sm font-semibold">{playedByLabel}</span></div>{receiptRows(messageInfoPlays,"played_at")}</section>}
      </>}
     </div>
    </div>
   </div>}
  {imageViewer&&<ImageViewer url={imageViewer.url} title={imageViewer.title} onClose={()=>setImageViewer(null)}/>}
  <ReactionEmojiPicker open={!!emojiPicker} title={emojiTitle} selected={emojiPicker?(reactions[emojiPicker.id]||[]).find(r=>r.user_id===me?.id)?.emoji:undefined} onClose={()=>setEmojiPicker(null)} onPick={emoji=>emojiPicker&&react(emojiPicker,emoji)}/>
  {reactBar&&<div className="fixed inset-0 z-30 bg-black/35" onClick={()=>setReactBar(null)}/>} 
   {rxDetail&&<div className="fixed inset-0 z-50 flex items-end bg-black/80" onClick={()=>setRxDetail(null)}><div role="dialog" aria-modal="true" aria-labelledby="reaction-details-title" onClick={e=>e.stopPropagation()} className="max-h-[70vh] w-full overflow-y-auto rounded-t-3xl border-t border-white/10 bg-zinc-950 px-4 pt-2 pb-[max(20px,env(safe-area-inset-bottom))] shadow-2xl">
    <div className="mx-auto mb-1 h-1 w-10 rounded-full bg-zinc-700"/>
    <div className="mb-2 flex min-h-12 items-center justify-between"><b id="reaction-details-title" className="text-[17px]">{t.reactions}</b><button onClick={()=>setRxDetail(null)} aria-label={t.cancel} className="grid h-11 w-11 place-items-center rounded-full bg-zinc-900 text-zinc-200"><X className="h-5 w-5"/></button></div>
    {(reactions[rxDetail.id]||[]).length===0?<p className="border-t border-white/5 py-8 text-center text-sm text-zinc-500">{t.noReactions}</p>:(reactions[rxDetail.id]||[]).map(r=><div key={r.user_id+r.emoji} className="flex min-h-14 items-center gap-3 border-t border-white/5 py-2.5">
     <div className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-full bg-zinc-900 text-sm font-bold text-[#E5BB70]">{senders[r.user_id]?.avatar?<img src={senders[r.user_id]?.avatar||undefined} alt="" className="h-full w-full object-cover"/>:(r.user_id===me?.id?me?.name:senders[r.user_id]?.name||t.member)?.[0]?.toUpperCase()}</div>
     <span className="flex-1 truncate text-[15px] font-medium">{r.user_id===me?.id?t.you:senders[r.user_id]?.name||t.member}</span>
     <span className="text-2xl" aria-hidden="true">{r.emoji}</span>
    </div>)}
  </div></div>}
  {reportFor&&<div className="fixed inset-0 z-[60] bg-black/80 flex items-end" onClick={()=>setReportFor(null)}><div onClick={e=>e.stopPropagation()} className="w-full rounded-t-3xl bg-zinc-950 border-t border-white/10 p-4 pb-[max(20px,env(safe-area-inset-bottom))] max-h-[80vh] overflow-y-auto">
   <div className="flex justify-between items-center mb-3"><b>{t.reportTitle}</b><button onClick={()=>setReportFor(null)} aria-label={t.cancel}><X/></button></div>
   <div className="text-xs uppercase tracking-widest text-zinc-500 font-bold mb-2">{t.reportReason}</div>
   <div className="space-y-2">{REASONS.map(([k,label])=><button key={k} onClick={()=>setReportReason(k)} className={`w-full text-left px-4 py-3 rounded-2xl border ${reportReason===k?"bg-[#5C061F]/40 border-[#E5BB70]/60 text-[#E8BD74]":"bg-zinc-900 border-white/10 text-zinc-300"}`}>{label}</button>)}</div>
   <textarea value={reportNote} onChange={e=>setReportNote(e.target.value.slice(0,500))} placeholder={t.reportDetails} rows={3} className="mt-3 w-full rounded-2xl bg-zinc-900 border border-white/10 p-3 outline-none text-sm"/>
   <button disabled={busyMod} onClick={submitReport} className="mt-3 w-full h-12 rounded-2xl bg-[#5C061F] text-[#FFE6B2] font-black disabled:opacity-60">{t.submit}</button>
  </div></div>}
  {blockFor&&<div className="fixed inset-0 z-[60] bg-black/80 grid place-items-center px-8" onClick={()=>setBlockFor(null)}><div onClick={e=>e.stopPropagation()} className="w-full max-w-sm rounded-3xl bg-zinc-950 border border-white/10 p-6">
   <b className="text-lg">{t.blockTitle}</b><p className="text-sm text-zinc-400 mt-2">{t.blockBody}</p>
   <div className="mt-6 flex gap-3"><button onClick={()=>setBlockFor(null)} className="flex-1 h-12 rounded-2xl bg-zinc-900">{t.cancel}</button><button disabled={busyMod} onClick={confirmBlock} className="flex-1 h-12 rounded-2xl bg-red-500 text-black font-black disabled:opacity-60">{t.block}</button></div>
  </div></div>}
  {confirmDel&&<div className="fixed inset-0 z-50 bg-black/80 grid place-items-center px-8" onClick={()=>setConfirmDel(null)}><div onClick={e=>e.stopPropagation()} className="w-full max-w-sm rounded-3xl bg-zinc-950 border border-white/10 p-6"><b className="text-lg">{t.deleteMsg}</b><div className="mt-6 flex gap-3"><button onClick={()=>setConfirmDel(null)} className="flex-1 h-12 rounded-2xl bg-zinc-900">{t.cancel}</button><button onClick={()=>deleteMsg(confirmDel)} className="flex-1 h-12 rounded-2xl bg-red-500 text-black font-black">{t.delete}</button></div></div></div>}
 </div>;

 return <div className="fixed inset-0 bg-background text-foreground overflow-hidden" style={{paddingTop:"env(safe-area-inset-top)",paddingBottom:"env(safe-area-inset-bottom)"}}><div className="max-w-xl mx-auto h-full bg-background flex flex-col"><header className="shrink-0 px-4 pt-3 pb-3 border-b border-border"><div className="flex items-center justify-between gap-3"><div className="flex items-center gap-3 min-w-0"><button onClick={goBack} aria-label={t.back} className="w-10 h-10 rounded-full bg-secondary grid place-items-center shrink-0"><ArrowLeft className="w-5 h-5"/></button><span role="img" aria-label="Prayer & Fire" className="w-11 h-11 shrink-0 rounded-full border border-[#E5BB70]/60 bg-[#5C061F] grid place-items-center"><img src={brandLogo} alt="" className="h-full w-full rounded-full object-cover" /></span><div className="flex-1 min-w-0"><div className="text-[10px] tracking-[.2em] text-[#E5BB70] font-bold">PRAYER &amp; FIRE</div><h1 className="truncate text-lg font-bold leading-tight">{t.title}</h1>{me&&<div className="text-xs text-muted-foreground truncate">{me.name||t.member}</div>}</div></div><div className="flex items-center gap-1 shrink-0"><button type="button"
   aria-label={generalPrayerLive ? `${GENERAL_PRAYER_ROOM_NAME} · ${generalPrayerNotice}` : GENERAL_PRAYER_ROOM_NAME}
   onClick={() => { setGeneralInviteMode("none"); setGeneralInviteGroups([]); setGeneralCallPrompt(true); }}
   className={`grid size-9 shrink-0 place-items-center rounded-full bg-secondary ${generalPrayerLive ? "text-emerald-600 dark:text-emerald-400 motion-safe:animate-pulse" : "text-[#D5AD6C]"}`}>
   <Phone className="size-5" aria-hidden="true" />
  </button><button onClick={()=>setPushSheet(true)} aria-label={pushSettingsLabel} className="w-9 h-9 rounded-full bg-secondary text-[#D5AD6C] grid place-items-center"><Bell className="w-5 h-5"/></button>
 <button type="button" onClick={() => {setContactQuery("");setNewConversation(true);}} aria-label={L("New conversation","Nueva conversación","Nova conversa")} className="grid size-10 place-items-center rounded-full text-[#D5AD6C]"><Plus size={20}/></button>
 <button type="button" onClick={() => setCommunityMenu(true)} aria-label={t.options} className="grid size-10 place-items-center rounded-full text-[#D5AD6C]"><MoreHorizontal size={20} /></button>
 </div></div></header>
 <div ref={setMinimizedCallHost} className="shrink-0 empty:hidden" />
 {livePrayerInvite}
 <AlertDialog open={!!incomingGroupInvite} onOpenChange={open=>{if(!open&&!acceptingGroupInvite)dismissGroupInvite();}}>
  <AlertDialogContent className="z-[190]">
   <AlertDialogHeader>
    <AlertDialogTitle>{L("Group invitation","Invitación a un grupo","Convite para um grupo")}</AlertDialogTitle>
    <AlertDialogDescription>{L("Join this Prayer & Fire group with your signed-in account?","¿Quieres unirte a este grupo de Prayer & Fire con la cuenta que tienes abierta?","Deseja entrar neste grupo de Prayer & Fire com sua conta atual?")}</AlertDialogDescription>
   </AlertDialogHeader>
   <AlertDialogFooter>
    <AlertDialogCancel disabled={acceptingGroupInvite}>{t.cancel}</AlertDialogCancel>
    <AlertDialogAction disabled={acceptingGroupInvite} onClick={event=>{event.preventDefault();void acceptGroupInvite();}}>
     {acceptingGroupInvite?t.loading:L("Join group","Unirme al grupo","Entrar no grupo")}
    </AlertDialogAction>
   </AlertDialogFooter>
  </AlertDialogContent>
 </AlertDialog>
 <AlertDialog open={generalCallPrompt} onOpenChange={setGeneralCallPrompt}>
  <AlertDialogContent className="z-[190]">
   <AlertDialogHeader>
    <AlertDialogTitle>{GENERAL_PRAYER_ROOM_NAME}</AlertDialogTitle>
    <AlertDialogDescription>
     {generalPrayerLive ? <>
      <span className="mr-2 inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-300">
       <span className="size-2 rounded-full bg-emerald-500" />{L("LIVE", "EN VIVO", "AO VIVO")}
      </span>
      {(liveRooms[GENERAL_PRAYER_ROOM_ID] ?? 0) > 0 && <span>{participantCount(liveRooms[GENERAL_PRAYER_ROOM_ID])}</span>}
     </> : L("Start a call in the general prayer room.", "Inicia una llamada en la sala general de oración.", "Inicie uma chamada na sala geral de oração.")}
    </AlertDialogDescription>
   </AlertDialogHeader>
   {isStaff && activeRoomId !== GENERAL_PRAYER_ROOM_ID && <fieldset className="max-h-52 space-y-2 overflow-auto text-sm">
    <legend className="font-medium">{L("Notify", "Notificar", "Notificar")}</legend>
    <label className="block"><input type="radio" name="prayer-audience" checked={generalInviteMode === "none"} onChange={() => setGeneralInviteMode("none")} /> {L("Nobody", "A nadie", "Ninguém")}</label>
    <label className="block"><input type="radio" name="prayer-audience" checked={generalInviteMode === "groups"} onChange={() => setGeneralInviteMode("groups")} /> {L("Selected groups", "Grupos seleccionados", "Grupos selecionados")}</label>
    <label className="block"><input type="radio" name="prayer-audience" checked={generalInviteMode === "global"} onChange={() => setGeneralInviteMode("global")} /> {L("All Community members", "Toda la Comunidad", "Toda a Comunidade")}</label>
    {generalInviteMode === "groups" && groups.map(group => <label key={group.id} className="block pl-4">
     <input type="checkbox" checked={generalInviteGroups.includes(group.id)} onChange={event => {
      const checked = event.currentTarget.checked;
      setGeneralInviteGroups(ids => checked ? [...ids, group.id] : ids.filter(id => id !== group.id));
     }} /> {group.name}
    </label>)}
   </fieldset>}
   <AlertDialogFooter>
    <AlertDialogCancel>{L("Cancel", "Cancelar", "Cancelar")}</AlertDialogCancel>
    <AlertDialogAction disabled={generalInviteMode === "groups" && !generalInviteGroups.length} className="bg-emerald-700 text-white hover:bg-emerald-800" onClick={() => {
     if (me?.id) openCall({ groupId: GENERAL_PRAYER_ROOM_ID, name: GENERAL_PRAYER_ROOM_NAME, userId: me.id, userName: me.name || t.member, userAvatar: me.avatar, language: lang, inviteGroupIds: isStaff ? generalInviteMode === "global" ? null : generalInviteMode === "groups" ? generalInviteGroups : undefined : undefined });
    }}>
     {activeRoomId === GENERAL_PRAYER_ROOM_ID
      ? L("Return to prayer call", "Volver a la llamada de oración", "Voltar à chamada de oração")
      : generalPrayerLive
       ? L("Join prayer call", "Unirse a la llamada de oración", "Entrar na chamada de oração")
       : L("Start prayer call", "Iniciar llamada de oración", "Iniciar chamada de oração")}
    </AlertDialogAction>
   </AlertDialogFooter>
  </AlertDialogContent>
 </AlertDialog>
 {communityMenu && <div className="fixed inset-0 z-[140] flex items-end bg-black/60" onClick={() => setCommunityMenu(false)}>
  <div role="dialog" aria-modal="true" aria-label={t.options} onClick={event => event.stopPropagation()}
   className="w-full rounded-t-2xl border-t border-border bg-popover px-4 pt-2 text-popover-foreground pb-[max(16px,env(safe-area-inset-bottom))]">
   <div className="flex items-center justify-between"><b>{t.options}</b><button type="button" onClick={() => setCommunityMenu(false)} aria-label={t.cancel} className="grid size-11 place-items-center"><X size={19} /></button></div>
   <button type="button" onClick={()=>{setCommunityMenu(false);setDiscoverOpen(true);void loadDiscover()}} className="flex min-h-12 w-full items-center gap-3 border-t border-border text-left"><Users size={19}/>{L("Explore community groups","Explorar grupos de la comunidad","Explorar grupos da comunidade")}</button>
   {isStaff && <button type="button" onClick={() => { setCommunityMenu(false); setPanel(true); }} className="flex min-h-12 w-full items-center gap-3 border-t border-border text-left">
    <ShieldCheck size={19} />{L("Administration and moderation", "Administración y moderación", "Administração e moderação")}
   </button>}
   <button type="button" onClick={() => { setCommunityMenu(false); setSafety(true); }} className="flex min-h-12 w-full items-center gap-3 border-t border-border text-left">
    <Info size={19} />{L("Community rules and safety", "Reglas y seguridad", "Regras e segurança")}
   </button>
  </div>
 </div>}

 {directListError && <button type="button" className="px-4 py-2 text-sm text-destructive" onClick={()=>void refreshDirectThreads()}>{L("Reload private chats","Recargar chats privados","Recarregar conversas privadas")}</button>}
 {newConversation && <section className="fixed inset-0 z-[105] flex flex-col bg-background text-foreground pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
  <header className="flex items-center gap-2 border-b border-border p-2"><button type="button" onClick={()=>setNewConversation(false)} className="grid size-11 place-items-center rounded-full bg-secondary" aria-label={t.back}><ArrowLeft size={20}/></button><h2 className="font-semibold">{L("New conversation","Nueva conversación","Nova conversa")}</h2></header>
  <div className="space-y-3 px-4 pt-4">
   {canCreate&&<button type="button" className="flex min-h-12 w-full items-center gap-3 rounded-2xl bg-secondary px-3 text-left font-medium" onClick={()=>{setNewConversation(false);setCreate(true);}}><Users size={18}/>{L("New group","Nuevo grupo","Novo grupo")}</button>}
   <label className="flex min-h-12 items-center gap-2 rounded-2xl bg-secondary px-3"><Search size={18}/><input autoFocus value={contactQuery} onChange={e=>setContactQuery(e.target.value)} className="min-w-0 flex-1 bg-transparent outline-none" placeholder={L("Name, username or phone","Nombre, usuario o teléfono","Nome, usuário ou telefone")}/></label>
  </div>
  <div className="flex-1 overflow-y-auto px-4 pt-2">
   {contactsLoading&&<p className="py-4 text-sm text-muted-foreground">{t.loading}</p>}
   {contactsFailed&&<p role="alert" className="py-4 text-sm text-destructive">{L("Search unavailable","Búsqueda no disponible","Busca indisponível")}</p>}
   {!contactsLoading&&!contactsFailed&&contactQuery.trim().length>=2&&!contacts.length&&<p className="py-4 text-sm text-muted-foreground">{L("No matching contacts","No se encontraron contactos","Nenhum contato encontrado")}</p>}
   {contacts.map(contact=><button key={contact.id} type="button" onClick={()=>{setDirectPeer({id:contact.id,name:contact.username||t.member});setNewConversation(false);}} className="flex min-h-14 w-full items-center gap-3 border-b border-border text-left"><span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-full bg-secondary">{contact.avatar_url?<img src={contact.avatar_url} alt="" className="size-full object-cover"/>:(contact.username||t.member).slice(0,1).toUpperCase()}</span><span className="truncate">{contact.username||t.member}</span></button>)}
  </div>
 </section>}
 {directPeer&&me?.id&&<DirectMessages key={directPeer.id} inline otherId={directPeer.id} name={directPeer.name||t.member} userId={me.id} language={lang} onClose={()=>{setDirectPeer(undefined);void refreshDirectThreads();}}/>}
 {safety && <SafetyRulesModal lang={lang} onClose={() => setSafety(false)} />}
<Dialog open={discoverOpen} onOpenChange={setDiscoverOpen}>
  <DialogContent className="max-h-[80dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl">
    <DialogTitle>{L("Explore community groups","Explorar grupos de la comunidad","Explorar grupos da comunidade")}</DialogTitle>
    <DialogDescription className="sr-only">{L("Browse groups you can join.","Consulta los grupos a los que puedes unirte.","Veja os grupos dos quais você pode participar.")}</DialogDescription>
    <div>{discoverLoading?<p className="mt-2 text-xs text-muted-foreground">{t.loading}</p>:discoverList.filter(group=>!groups.some(joined=>joined.id===group.id)).map(group=><div key={group.id} className="mt-3 flex items-center justify-between gap-3 border-t border-border pt-3"><div className="min-w-0"><p className="truncate text-sm font-medium">{group.name}</p><p className="truncate text-xs text-muted-foreground">{group.description||""}</p></div><button onClick={()=>joinPublicGroup(group)} className="shrink-0 rounded-xl border border-[#E5BB70]/40 px-3 py-2 text-xs font-bold text-[#E5BB70]">{L("Join","Unirse","Entrar")}</button></div>)}</div>
  </DialogContent>
</Dialog>
<div className="shrink-0 px-4 pt-3 pb-2">
 <div className="flex min-h-11 items-center gap-2 rounded-2xl border border-border bg-secondary px-3"><Search aria-hidden="true" className="size-5 shrink-0 text-muted-foreground"/><input type="search" value={q} onChange={e=>setQ(e.target.value)} aria-label={L("Search chats","Buscar chats","Buscar conversas")} placeholder={t.search} className="min-w-0 flex-1 bg-transparent outline-none [&::-webkit-search-cancel-button]:hidden"/>{q&&<button type="button" aria-label={L("Clear search","Borrar búsqueda","Limpar busca")} onClick={()=>setQ("")} className="grid size-10 shrink-0 place-items-center rounded-full hover:bg-accent"><X className="size-4"/></button>}</div>
 {showArchived?<button type="button" onClick={()=>setShowArchived(false)} className="mt-1 flex min-h-11 items-center gap-2 text-sm font-medium"><ArrowLeft className="size-4"/>{activeLabel}</button>:<div className="mt-2 flex gap-2 overflow-x-auto pb-1" role="group" aria-label={L("Chat filters","Filtros de chat","Filtros de conversa")}>
 {([["all",L("All","Todos","Todas")],["unread",L("Unread","No leídos","Não lidas")],["favorites",L("Favorites","Favoritos","Favoritas")],["groups",L("Groups","Grupos","Grupos")]] as const).map(([key,label])=><button key={key} type="button" aria-pressed={filter===key} onClick={()=>setFilter(key)} className={`min-h-11 shrink-0 whitespace-nowrap rounded-full border px-3 text-sm font-medium ${filter===key?"border-[#D5AD6C]/50 bg-[#5C061F] text-[#FFE6B2]":"border-border bg-secondary text-foreground"}`}>{label}</button>)}
 </div>}
 {!showArchived&&<button type="button" onClick={()=>setShowArchived(true)} className="flex min-h-11 w-full items-center gap-2 px-1 text-sm text-muted-foreground"><FileText className="size-4"/>{archivedLabel}<ChevronRight className="ml-auto size-4"/></button>}
 </div><div className="flex-1 min-h-0 overflow-y-auto px-3 pb-8" style={{overscrollBehaviorY:"contain"}} onTouchStart={e=>{const p=e.touches[0];refreshTouch.current=e.currentTarget.scrollTop<=0&&p?{x:p.clientX,y:p.clientY}:null}} onTouchCancel={()=>{refreshTouch.current=null}} onTouchEnd={async e=>{const start=refreshTouch.current;refreshTouch.current=null;const p=e.changedTouches[0];if(!start||!p||p.clientY-start.y<65||Math.abs(p.clientX-start.x)>45||refreshBusy.current||!me?.id)return;refreshBusy.current=true;setRefreshingChats(true);try{await Promise.all([loadGroups(me.id),loadDiscover(),refreshDirectThreads()])}finally{refreshBusy.current=false;setRefreshingChats(false)}}}>{refreshingChats&&<div role="status" className="py-3 text-center text-sm text-muted-foreground"><span className="inline-block size-5 animate-spin rounded-full border-2 border-current border-t-transparent align-middle mr-2"/>{t.loading}</div>}{listLoading&&unifiedChats.length===0?<div className="py-20 text-center text-muted-foreground text-sm">{t.loading}</div>:listError&&unifiedChats.length===0?<div className="py-20 text-center px-8"><p className="text-sm text-muted-foreground">{t.loadError}</p><button onClick={()=>me&&loadGroups(me.id)} className="mt-4 h-11 px-6 rounded-2xl bg-[#5C061F] text-[#FFE6B2] font-black">{t.retry}</button></div>:unifiedChats.length===0?<div className="py-20 text-center px-8"><div className="w-16 h-16 rounded-full bg-[#5C061F]/30 text-[#E5BB70] grid place-items-center mx-auto mb-4"><Users className="w-7 h-7"/></div><h2 className="font-bold text-lg">{q.trim()?t.noResults:showArchived?L("No archived chats","No hay chats archivados","Nenhuma conversa arquivada"):filter!=="all"?L("No chats in this filter","No hay chats en este filtro","Nenhuma conversa neste filtro"):t.empty}</h2>{!q.trim()&&!showArchived&&filter==="all"&&<p className="text-sm text-muted-foreground mt-2">{canCreate?t.sub:`${t.sub} ${t.onlyAdminsCreate}`}</p>}</div>:unifiedChats.map(chat=>chat.type==="direct"?<div key={`direct:${chat.thread.id}`} className="border-b border-border"><div className="flex items-center gap-1"><button type="button"
 onClick={()=>setDirectPeer({id:chat.thread.id,name:chat.thread.username||t.member})}
 className="flex min-h-[76px] min-w-0 flex-1 items-center gap-3 rounded-lg px-2 text-left active:bg-accent">
 <span className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-full bg-primary text-primary-foreground">{chat.thread.avatar_url?<img src={chat.thread.avatar_url} alt="" className="size-full object-cover"/>:(chat.thread.username||t.member).slice(0,1).toUpperCase()}</span>
 <span className="min-w-0 flex-1"><strong className="flex items-center gap-1">{chat.pinned&&<Star aria-hidden="true" className="size-3.5 shrink-0 fill-current text-[#D5AD6C]"/>}<span className="truncate">{chat.thread.username||t.member}</span></strong><span className="block truncate text-sm text-muted-foreground">{chat.thread.body}</span></span>
 <span className="text-xs text-muted-foreground">{new Date(chat.thread.created_at).toLocaleTimeString([],{hour:"numeric",minute:"2-digit"})}{chat.thread.unread>0&&<span className="ml-auto mt-1 grid size-5 place-items-center rounded-full bg-primary text-primary-foreground">{chat.thread.unread}</span>}</span>
 </button><button type="button" aria-expanded={directMenuId===chat.thread.id} aria-label={L("Chat options","Opciones del chat","Opções da conversa")} onClick={()=>setDirectMenuId(v=>v===chat.thread.id?undefined:chat.thread.id)} className="grid size-11 shrink-0 place-items-center rounded-full hover:bg-accent"><MoreHorizontal className="size-5"/></button></div>
 {directMenuId===chat.thread.id&&<div className="flex flex-wrap gap-2 px-2 pb-3"><button type="button" className="min-h-11 rounded-xl border border-border px-3 text-sm" onClick={()=>saveDirectPref(chat.thread.id,{favorite:!chat.pinned})}>{chat.pinned?L("Remove favorite","Quitar de favoritos","Remover dos favoritos"):L("Add to favorites","Agregar a favoritos","Adicionar aos favoritos")}</button><button type="button" className="min-h-11 rounded-xl border border-border px-3 text-sm" onClick={()=>saveDirectPref(chat.thread.id,{archived:!showArchived})}>{showArchived?unarchiveLabel:L("Archive","Archivar","Arquivar")}</button></div>}
 </div>:((g)=><div key={g.id} className="flex items-center gap-1 border-b border-border">
 <button type="button" onClick={()=>setSelected(g)} className="min-w-0 flex-1 min-h-[76px] text-left flex items-center gap-3 px-2 py-3 active:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D5AD6C] rounded-lg">{g.avatar?<img src={g.avatar} alt="" className="w-14 h-14 shrink-0 rounded-full object-cover border border-[#D5AD6C]/20"/>:<span className="w-14 h-14 shrink-0 rounded-full border border-[#E5BB70]/45 bg-[#5C061F] grid place-items-center"><img src={brandLogo} alt="" className="h-full w-full rounded-full object-cover" /></span>}<div className="min-w-0 flex-1"><div className="flex justify-between items-baseline gap-2"><div className="font-bold text-[16px] truncate flex items-center gap-1">{g.favorite&&<Star className="w-3.5 h-3.5 fill-current text-[#E5BB70] shrink-0"/>}<span className="truncate">{g.name}</span></div><span className={`shrink-0 text-[11px] tabular-nums ${g.unread>0?"text-[#D5AD6C] font-semibold":"text-muted-foreground"}`}>{g.lastTime}</span></div><div className="flex justify-between items-center gap-2"><div className={`min-w-0 flex-1 text-[13px] truncate mt-1 ${g.unread>0?"text-foreground font-medium":"text-muted-foreground"}`}>{groupSubtitle(g)}</div><div className="flex items-center gap-1 shrink-0">{g.muted&&<BellOff className="w-3.5 h-3.5 text-muted-foreground"/>}{g.unread>0&&<span className="min-w-5 h-5 px-1.5 rounded-full bg-[#5C061F] border border-[#D5AD6C]/40 text-[#FFE3AE] text-[11px] font-bold grid place-items-center shrink-0">{g.unread}</span>}</div></div>
  {(groupPrayerActivity[g.id]?.length ?? 0) > 0 && <span className="mt-1 block truncate text-xs font-medium text-foreground">
   {L("Prayer live", "Oración en vivo", "Oração ao vivo")} · {participantCount(groupPrayerActivity[g.id].length)}
  </span>}</div></button>
  {((groupPrayerActivity[g.id]?.length ?? 0) > 0 || connectedRoomId === g.id) && <button type="button"
   className="mr-2 min-h-11 shrink-0 rounded-full bg-[#5C061F] px-3 text-xs font-semibold text-[#FFE2A3]"
   aria-label={L(`Join prayer in ${g.name}`, `Unirse a la oración en ${g.name}`, `Entrar na oração em ${g.name}`)}
   onClick={() => {
    if (!me?.id) return;
    setSelected(g);
    openCall({groupId:g.id,name:g.name,userId:me.id,userName:me.name||t.member,userAvatar:me.avatar,language:lang,notifyOnStart:false});
   }}>{connectedRoomId === g.id ? L("Return", "Volver", "Voltar") : L("Join", "Unirse", "Entrar")}</button>}
 </div>)(chat.group))}</div>{noAccessGroup&&<div className="fixed inset-0 z-[130] bg-black/80 grid place-items-center px-8" onClick={()=>setNoAccessGroup(null)}><div onClick={e=>e.stopPropagation()} className="w-full max-w-sm rounded-3xl bg-card border border-border p-6 text-center">{noAccessGroup.avatar?<img src={noAccessGroup.avatar} alt="" className="w-16 h-16 rounded-full object-cover mx-auto"/>:<span className="w-16 h-16 rounded-full bg-[#5C061F] border border-[#E5BB70]/45 mx-auto grid place-items-center"><img src={brandLogo} alt="" className="h-full w-full rounded-full object-cover" /></span>}<b className="block mt-4 text-lg">{noAccessGroup.name}</b><p className="mt-1 text-xs text-muted-foreground">{noAccessGroup.memberCount} {noAccessGroup.memberCount===1?t.member:t.members}</p><b className="block mt-4 text-[#E5BB70] text-sm">{t.noAccessTitle}</b><p className="mt-2 text-sm text-muted-foreground">{t.noAccessBody}</p><button onClick={()=>setNoAccessGroup(null)} className="mt-6 w-full h-12 rounded-2xl bg-secondary">{t.back}</button></div></div>}{pushSheet&&<div className="fixed inset-0 z-[140] bg-black/80 flex items-end" onClick={()=>setPushSheet(false)}><div onClick={e=>e.stopPropagation()} className="w-full rounded-t-3xl bg-card border-t border-border p-5 pb-[max(20px,env(safe-area-inset-bottom))]"><div className="flex justify-between items-center mb-3"><b>{pushSettingsLabel}</b><button onClick={()=>setPushSheet(false)} aria-label={t.cancel}><X/></button></div><PushToggle lang={lang}/></div></div>}{canCreate&&<CreateGroupModal open={create} onClose={()=>setCreate(false)} onCreate={createGroup} language={lang}/>}</div></div>;
}
