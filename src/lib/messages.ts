import type { SupabaseClient } from "@supabase/supabase-js";
import {
  isListingMessagingAllowed,
  listingMessagingBlockedMessage,
} from "@/lib/listing-messaging";

/** Okunmamış: `false` veya `null` (Postgres’te varsayılan / eski satırlar null olabilir). */
export const MESSAGES_UNREAD_FILTER = "is_read.is.null,is_read.eq.false";

/** Mobil / SQL şeması ile uyumlu (011_messages benzeri). */
export type ConversationRow = {
  id: string;
  listing_id: string;
  sender_id: string;
  receiver_id: string;
  updated_at: string | null;
  created_at?: string | null;
};

export type MessageRow = {
  id: string;
  conversation_id: string;
  sender_id: string;
  content: string;
  is_read: boolean | null;
  created_at: string | null;
  client_message_id?: string | null;
  edited_at?: string | null;
};

export async function deleteOwnMessage(
  supabase: SupabaseClient,
  messageId: string
): Promise<boolean> {
  const { data, error } = await supabase.rpc("delete_own_message", {
    p_id: messageId,
  });
  if (error) {
    console.warn("delete_own_message:", error.message);
    return false;
  }
  return data === true;
}

export async function editOwnMessage(
  supabase: SupabaseClient,
  messageId: string,
  content: string
): Promise<boolean> {
  const { data, error } = await supabase.rpc("edit_own_message", {
    p_id: messageId,
    p_content: content,
  });
  if (error) {
    console.warn("edit_own_message:", error.message);
    return false;
  }
  return data === true;
}

/** Engellenen kullanıcı id’leri (iki yön). */
export async function fetchBlockedPeerIds(
  supabase: SupabaseClient,
  userId: string
): Promise<Set<string>> {
  const set = new Set<string>();
  const [{ data: out }, { data: inc }] = await Promise.all([
    supabase.from("user_blocks").select("blocked_id").eq("blocker_id", userId),
    supabase.from("user_blocks").select("blocker_id").eq("blocked_id", userId),
  ]);
  for (const r of out ?? []) {
    const id = (r as { blocked_id?: string }).blocked_id;
    if (id) set.add(String(id));
  }
  for (const r of inc ?? []) {
    const id = (r as { blocker_id?: string }).blocker_id;
    if (id) set.add(String(id));
  }
  return set;
}

export async function fetchHiddenConversationIdsForUser(
  supabase: SupabaseClient,
  userId: string
): Promise<Set<string>> {
  const { data, error } = await supabase
    .from("conversation_user_hides")
    .select("conversation_id")
    .eq("user_id", userId);

  if (error) {
    console.warn("conversation_user_hides:", error.message);
    return new Set();
  }
  const set = new Set<string>();
  for (const row of data ?? []) {
    const id = (row as { conversation_id?: string }).conversation_id;
    if (id) set.add(String(id));
  }
  return set;
}

export async function isConversationHiddenForUser(
  supabase: SupabaseClient,
  conversationId: string,
  userId: string
): Promise<boolean> {
  const { data, error } = await supabase
    .from("conversation_user_hides")
    .select("conversation_id")
    .eq("conversation_id", conversationId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    console.warn("conversation hide check:", error.message);
    return false;
  }
  return !!data;
}

/** Mobilde silinen sohbeti web’den yeniden açınca gizliliği kaldır. */
export async function unhideOwnConversation(
  supabase: SupabaseClient,
  conversationId: string,
  userId: string
): Promise<void> {
  const { error } = await supabase
    .from("conversation_user_hides")
    .delete()
    .eq("conversation_id", conversationId)
    .eq("user_id", userId);
  if (error) console.warn("unhide conversation:", error.message);
}

export async function hideConversationForUser(
  supabase: SupabaseClient,
  conversationId: string,
  userId: string
): Promise<void> {
  const { error } = await supabase.from("conversation_user_hides").insert({
    conversation_id: conversationId,
    user_id: userId,
  });
  if (error && error.code !== "23505") {
    console.warn("hide conversation:", error.message);
  }
}

/** Sohbeti yalnızca bu kullanıcıdan gizler (karşı taraf görür). App ile aynı RPC. */
export async function deleteOwnConversationForMe(
  supabase: SupabaseClient,
  conversationId: string,
  userId: string
): Promise<boolean> {
  const { data, error } = await supabase.rpc("delete_own_conversation", {
    p_conversation_id: conversationId,
  });
  if (!error && data && typeof data === "object") {
    const ok = (data as { ok?: boolean }).ok;
    if (ok === true) return true;
  }
  if (error) {
    console.warn("delete_own_conversation rpc:", error.message);
  }
  await hideConversationForUser(supabase, conversationId, userId);
  return true;
}

/** Mesaj yazılmadan terk edilen boş sohbeti listeden kaldır. */
export async function discardEmptyConversationIfAbandoned(
  supabase: SupabaseClient,
  conversationId: string,
  userId: string
): Promise<void> {
  const { count, error } = await supabase
    .from("messages")
    .select("*", { count: "exact", head: true })
    .eq("conversation_id", conversationId);
  if (error || (count ?? 0) > 0) return;
  await hideConversationForUser(supabase, conversationId, userId);
}

async function fetchConversationIdsHavingMessages(
  supabase: SupabaseClient,
  conversationIds: string[]
): Promise<Set<string>> {
  const withMessages = new Set<string>();
  if (conversationIds.length === 0) return withMessages;

  // Tüm mesaj satırlarını çekmek yerine konuşma başına 1 satır (index’li, ucuz).
  const concurrency = 16;
  for (let i = 0; i < conversationIds.length; i += concurrency) {
    const chunk = conversationIds.slice(i, i + concurrency);
    const results = await Promise.all(
      chunk.map(async (id) => {
        const { data, error } = await supabase
          .from("messages")
          .select("conversation_id")
          .eq("conversation_id", id)
          .limit(1)
          .maybeSingle();
        if (error) return null;
        const cid = (data as { conversation_id?: string } | null)?.conversation_id;
        return cid ? String(cid) : null;
      })
    );
    for (const id of results) {
      if (id) withMessages.add(id);
    }
  }
  return withMessages;
}

/** Liste / sidebar için makul üst sınır — eski sohbetler sonsuz büyütmesin. */
export const MAX_CONVERSATIONS_LIST = 80;

export function sortConversationsByLastMessage(
  rows: ConversationRow[],
  lastMap: Map<string, { created_at?: string | null }>
): ConversationRow[] {
  return [...rows].sort((a, b) => {
    const ta =
      lastMap.get(a.id)?.created_at || a.updated_at || a.created_at || "";
    const tb =
      lastMap.get(b.id)?.created_at || b.updated_at || b.created_at || "";
    return tb.localeCompare(ta);
  });
}

/** Sohbet açılışında ilk yüklenen mesaj (yeniden eskiye; sonra ters çevrilir). */
export const MAX_THREAD_MESSAGES_INITIAL = 100;

export async function fetchConversationsForUser(
  supabase: SupabaseClient,
  userId: string
): Promise<ConversationRow[]> {
  const [{ data, error }, hiddenIds] = await Promise.all([
    supabase
      .from("conversations")
      .select("id,listing_id,sender_id,receiver_id,updated_at,created_at")
      .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`)
      .order("updated_at", { ascending: false, nullsFirst: false })
      .limit(MAX_CONVERSATIONS_LIST),
    fetchHiddenConversationIdsForUser(supabase, userId),
  ]);

  if (error) {
    console.warn("conversations:", error.message);
    return [];
  }
  const visible = ((data ?? []) as ConversationRow[]).filter(
    (c) => !hiddenIds.has(c.id)
  );
  const withMessages = await fetchConversationIdsHavingMessages(
    supabase,
    visible.map((c) => c.id)
  );
  return visible.filter((c) => withMessages.has(c.id));
}

export function otherParticipantId(c: ConversationRow, userId: string): string {
  return c.sender_id === userId ? c.receiver_id : c.sender_id;
}

export async function fetchConversationById(
  supabase: SupabaseClient,
  conversationId: string,
  userId: string
): Promise<ConversationRow | null> {
  const { data, error } = await supabase
    .from("conversations")
    .select("id,listing_id,sender_id,receiver_id,updated_at,created_at")
    .eq("id", conversationId)
    .maybeSingle();

  if (error || !data) {
    if (error) console.warn("conversation by id:", error.message);
    return null;
  }
  const row = data as ConversationRow;
  if (row.sender_id !== userId && row.receiver_id !== userId) return null;
  return row;
}

export async function fetchMessagesForConversation(
  supabase: SupabaseClient,
  conversationId: string
): Promise<MessageRow[]> {
  const { data, error } = await supabase
    .from("messages")
    .select("id,conversation_id,sender_id,content,is_read,created_at,edited_at")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .limit(MAX_THREAD_MESSAGES_INITIAL);

  if (error) {
    console.warn("messages:", error.message);
    return [];
  }
  // UI eskiden yeniye bekliyor
  return ((data ?? []) as MessageRow[]).reverse();
}

/** Konuşma başına son mesaj (önizleme). */
export async function fetchLastMessagesByConversationIds(
  supabase: SupabaseClient,
  conversationIds: string[]
): Promise<Map<string, Pick<MessageRow, "content" | "created_at" | "sender_id">>> {
  const map = new Map<
    string,
    Pick<MessageRow, "content" | "created_at" | "sender_id">
  >();
  if (conversationIds.length === 0) return map;

  // Eski hali tüm mesajları indiriyordu — konuşma başına 1 satır.
  const concurrency = 16;
  for (let i = 0; i < conversationIds.length; i += concurrency) {
    const chunk = conversationIds.slice(i, i + concurrency);
    const rows = await Promise.all(
      chunk.map(async (id) => {
        const { data, error } = await supabase
          .from("messages")
          .select("conversation_id,content,created_at,sender_id")
          .eq("conversation_id", id)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (error || !data) return null;
        return data as {
          conversation_id: string;
          content: string;
          created_at: string | null;
          sender_id: string;
        };
      })
    );
    for (const row of rows) {
      if (!row?.conversation_id) continue;
      map.set(row.conversation_id, {
        content: row.content,
        created_at: row.created_at,
        sender_id: row.sender_id,
      });
    }
  }
  return map;
}

/** Okunmamış gelen mesaj sayısı (rozet). Hafif yol — gizlilik/boş filtre yok. */
export async function countUnreadMessages(
  supabase: SupabaseClient,
  userId: string
): Promise<number> {
  const { data: convs, error: convErr } = await supabase
    .from("conversations")
    .select("id")
    .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`)
    .order("updated_at", { ascending: false, nullsFirst: false })
    .limit(MAX_CONVERSATIONS_LIST);

  if (convErr) {
    console.warn("unread conversations:", convErr.message);
    return 0;
  }
  const ids = (convs ?? [])
    .map((c) => (c as { id?: string }).id)
    .filter((id): id is string => Boolean(id));
  if (ids.length === 0) return 0;

  const { count, error } = await supabase
    .from("messages")
    .select("*", { count: "exact", head: true })
    .in("conversation_id", ids)
    .neq("sender_id", userId)
    .or(MESSAGES_UNREAD_FILTER);

  if (error) {
    if (error.message) console.warn("unread messages count:", error.message);
    return 0;
  }
  return count ?? 0;
}

export type ListingMessageSummary = {
  id: string;
  title: string | null;
  image_url: string | null;
  listing_number: number | string | null;
  moderation_status?: string | null;
  activation_status?: string | null;
  activated_at?: string | null;
  created_at?: string | null;
};

export type ListingConversationStatus =
  | { active: true }
  | { active: false; message: string };

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function listingRefKey(value: string | number | null | undefined): string {
  return String(value ?? "").trim().toLowerCase();
}

function isUuidRef(value: string): boolean {
  return UUID_RE.test(value);
}

function isListingNumberRef(value: string): boolean {
  return /^\d{4,14}$/.test(value);
}

function indexListingSummary(
  map: Map<string, ListingMessageSummary>,
  row: ListingMessageSummary
) {
  const idKey = listingRefKey(row.id);
  if (idKey) map.set(idKey, row);
  const numKey = listingRefKey(row.listing_number);
  if (numKey) map.set(numKey, row);
}

export function listingSummaryForConversation(
  map: Map<string, ListingMessageSummary>,
  listingId: string | null | undefined
): ListingMessageSummary | undefined {
  const key = listingRefKey(listingId);
  if (!key) return undefined;
  return map.get(key);
}

/** Mesajlaşmaya açık mı? (DB trigger listing_is_active_for_messaging ile uyumlu). */
export function listingConversationStatus(
  listing: ListingMessageSummary | null | undefined
): ListingConversationStatus {
  if (isListingMessagingAllowed(listing)) {
    return { active: true };
  }
  return {
    active: false,
    message: listingMessagingBlockedMessage(listing),
  };
}

const LISTING_SUMMARY_SELECT =
  "id,title,image_url,listing_number,moderation_status,activation_status,activated_at,created_at,live_until";
const LISTING_SUMMARY_CHUNK = 80;

const LISTING_SUMMARY_SELECT_LEGACY =
  "id,title,image_url,listing_number,moderation_status,created_at";

async function fetchListingSummaryRows(
  supabase: SupabaseClient,
  column: "id" | "listing_number",
  values: string[]
): Promise<ListingMessageSummary[]> {
  const out: ListingMessageSummary[] = [];
  for (let i = 0; i < values.length; i += LISTING_SUMMARY_CHUNK) {
    const chunk = values.slice(i, i + LISTING_SUMMARY_CHUNK);
    let data:
      | ListingMessageSummary[]
      | null = null;
    let error: { message: string } | null = null;

    const primary = await supabase
      .from("listings")
      .select(LISTING_SUMMARY_SELECT)
      .in(column, chunk);
    data = (primary.data ?? null) as ListingMessageSummary[] | null;
    error = primary.error;

    if (error && /activation_status|activated_at|live_until/i.test(error.message)) {
      const legacy = await supabase
        .from("listings")
        .select(LISTING_SUMMARY_SELECT_LEGACY)
        .in(column, chunk);
      data = (legacy.data ?? null) as ListingMessageSummary[] | null;
      error = legacy.error;
    }
    if (error) {
      console.warn(`listings batch (messages ${column}):`, error.message);
      continue;
    }
    for (const row of data ?? []) {
      out.push(row as ListingMessageSummary);
    }
  }
  return out;
}

export async function fetchListingSummariesByIds(
  supabase: SupabaseClient,
  listingIds: string[]
): Promise<Map<string, ListingMessageSummary>> {
  const map = new Map<string, ListingMessageSummary>();
  const refs = [
    ...new Set(
      listingIds.map(listingRefKey).filter((id) => id.length > 0)
    ),
  ];
  if (refs.length === 0) return map;

  const uuids = refs.filter(isUuidRef);
  const numbers = refs.filter(isListingNumberRef);

  const [byId, byNumber] = await Promise.all([
    uuids.length > 0
      ? fetchListingSummaryRows(supabase, "id", uuids)
      : Promise.resolve([]),
    numbers.length > 0
      ? fetchListingSummaryRows(supabase, "listing_number", numbers)
      : Promise.resolve([]),
  ]);

  for (const row of [...byId, ...byNumber]) {
    indexListingSummary(map, row);
  }
  return map;
}

export type ProfileMessageSummary = {
  id: string;
  full_name: string | null;
  username: string | null;
  avatar_url: string | null;
};

export async function fetchProfilesByIds(
  supabase: SupabaseClient,
  userIds: string[]
): Promise<Map<string, ProfileMessageSummary>> {
  const map = new Map<string, ProfileMessageSummary>();
  if (userIds.length === 0) return map;
  const { data, error } = await supabase
    .from("profiles")
    .select("id,full_name,username,avatar_url")
    .in("id", userIds);

  if (error) {
    console.warn("profiles batch (messages):", error.message);
    return map;
  }
  for (const row of data ?? []) {
    const r = row as ProfileMessageSummary;
    if (r.id) map.set(String(r.id), r);
  }
  return map;
}

export function profileDisplayName(p: ProfileMessageSummary | null): string {
  if (!p) return "Kullanıcı";
  const fn = p.full_name != null ? String(p.full_name).trim() : "";
  if (fn) return fn;
  const un = p.username != null ? String(p.username).trim() : "";
  if (un) return un;
  return "Kullanıcı";
}

/** Konuşma başına, karşı tarafın okunmamış mesajları (ben alıcıyken). */
export async function fetchUnreadCountsByConversation(
  supabase: SupabaseClient,
  userId: string,
  conversationIds: string[]
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (conversationIds.length === 0) return counts;

  const { data, error } = await supabase
    .from("messages")
    .select("conversation_id")
    .in("conversation_id", conversationIds)
    .neq("sender_id", userId)
    .or(MESSAGES_UNREAD_FILTER);

  if (error) {
    console.warn("unread by conversation:", error.message);
    return counts;
  }
  for (const row of data ?? []) {
    const cid = (row as { conversation_id?: string }).conversation_id;
    if (!cid) continue;
    counts.set(cid, (counts.get(cid) ?? 0) + 1);
  }
  return counts;
}

/**
 * İlan + iki kullanıcı için mevcut konuşmayı bulur (her iki yön).
 * Yoksa null — yeni satır `sender_id` = başlatan olacak şekilde eklenir.
 */
export async function findConversationForListingAndPair(
  supabase: SupabaseClient,
  listingId: string,
  aUserId: string,
  bUserId: string
): Promise<{ id: string } | null> {
  const { data: one } = await supabase
    .from("conversations")
    .select("id")
    .eq("listing_id", listingId)
    .eq("sender_id", aUserId)
    .eq("receiver_id", bUserId)
    .maybeSingle();
  if (one && typeof (one as { id?: string }).id === "string")
    return { id: (one as { id: string }).id };

  const { data: two } = await supabase
    .from("conversations")
    .select("id")
    .eq("listing_id", listingId)
    .eq("sender_id", bUserId)
    .eq("receiver_id", aUserId)
    .maybeSingle();
  if (two && typeof (two as { id?: string }).id === "string")
    return { id: (two as { id: string }).id };

  return null;
}
