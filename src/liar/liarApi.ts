import type {
  CreateRoomResponse,
  LiarRoomSnapshot,
  LiarRoomSummary,
} from "./liarTypes";

export function liarApiBase(): string {
  return (import.meta.env.VITE_LIAR_API_URL as string | undefined) ?? "http://localhost:8080";
}

async function parseErr(res: Response): Promise<string> {
  try {
    const j = (await res.json()) as { error?: string };
    return j.error ?? res.statusText;
  } catch {
    return res.statusText;
  }
}

export async function liarFetchSubjects(): Promise<string[]> {
  const base = liarApiBase();
  const res = await fetch(`${base}/api/liar/subjects`);
  if (!res.ok) throw new Error(await parseErr(res));
  return res.json();
}

export async function liarListRooms(): Promise<LiarRoomSummary[]> {
  const base = liarApiBase();
  const res = await fetch(`${base}/api/liar/rooms`);
  if (!res.ok) throw new Error(await parseErr(res));
  return res.json();
}

export async function liarCreateRoom(params: {
  displayName: string;
  playerId: string;
  roomName: string;
}): Promise<CreateRoomResponse> {
  const base = liarApiBase();
  const res = await fetch(`${base}/api/liar/rooms`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      displayName: params.displayName,
      playerId: params.playerId,
      roomName: params.roomName.trim() || undefined,
    }),
  });
  if (!res.ok) throw new Error(await parseErr(res));
  return res.json();
}

export async function liarJoinRoom(params: {
  roomCode: string;
  displayName: string;
  playerId: string;
}): Promise<void> {
  const base = liarApiBase();
  const res = await fetch(`${base}/api/liar/rooms/${params.roomCode}/join`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      displayName: params.displayName,
      playerId: params.playerId,
    }),
  });
  if (!res.ok) throw new Error(await parseErr(res));
}

export async function liarLeaveRoom(params: {
  roomCode: string;
  playerId: string;
}): Promise<void> {
  const base = liarApiBase();
  const res = await fetch(`${base}/api/liar/rooms/${params.roomCode}/leave`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId: params.playerId }),
  });
  if (!res.ok) throw new Error(await parseErr(res));
}

export async function liarKickPlayer(params: {
  roomCode: string;
  playerId: string;
  targetPlayerId: string;
}): Promise<void> {
  const base = liarApiBase();
  const res = await fetch(`${base}/api/liar/rooms/${params.roomCode}/kick`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId: params.playerId, targetPlayerId: params.targetPlayerId }),
  });
  if (!res.ok) throw new Error(await parseErr(res));
}

export async function liarTransferHost(params: {
  roomCode: string;
  playerId: string;
  targetPlayerId: string;
}): Promise<void> {
  const base = liarApiBase();
  const res = await fetch(`${base}/api/liar/rooms/${params.roomCode}/transfer-host`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId: params.playerId, targetPlayerId: params.targetPlayerId }),
  });
  if (!res.ok) throw new Error(await parseErr(res));
}

export async function liarSnapshot(
  roomCode: string,
  playerId: string,
): Promise<LiarRoomSnapshot> {
  const base = liarApiBase();
  const q = new URLSearchParams({ playerId });
  const res = await fetch(`${base}/api/liar/rooms/${roomCode}?${q}`);
  if (!res.ok) throw new Error(await parseErr(res));
  return res.json();
}

export async function liarReady(params: {
  roomCode: string;
  playerId: string;
  subject: string;
}): Promise<void> {
  const base = liarApiBase();
  const res = await fetch(`${base}/api/liar/rooms/${params.roomCode}/ready`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      playerId: params.playerId,
      subject: params.subject,
    }),
  });
  if (!res.ok) throw new Error(await parseErr(res));
}

export async function liarStart(params: {
  roomCode: string;
  playerId: string;
}): Promise<void> {
  const base = liarApiBase();
  const res = await fetch(`${base}/api/liar/rooms/${params.roomCode}/start`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId: params.playerId }),
  });
  if (!res.ok) throw new Error(await parseErr(res));
}

export async function liarSpeak(params: {
  roomCode: string;
  playerId: string;
  text: string;
}): Promise<void> {
  const base = liarApiBase();
  const res = await fetch(`${base}/api/liar/rooms/${params.roomCode}/speak`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      playerId: params.playerId,
      text: params.text,
    }),
  });
  if (!res.ok) throw new Error(await parseErr(res));
}

export async function liarChat(params: {
  roomCode: string;
  playerId: string;
  text: string;
}): Promise<void> {
  const base = liarApiBase();
  const res = await fetch(`${base}/api/liar/rooms/${params.roomCode}/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      playerId: params.playerId,
      text: params.text,
    }),
  });
  if (!res.ok) throw new Error(await parseErr(res));
}

export async function liarOpenDecisionVote(params: {
  roomCode: string;
  playerId: string;
}): Promise<void> {
  const base = liarApiBase();
  const res = await fetch(
    `${base}/api/liar/rooms/${params.roomCode}/open-decision-vote`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: params.playerId }),
    },
  );
  if (!res.ok) throw new Error(await parseErr(res));
}

export async function liarDecisionVote(params: {
  roomCode: string;
  playerId: string;
  choice: "MORE_SPEAK" | "END_GAME";
}): Promise<void> {
  const base = liarApiBase();
  const res = await fetch(`${base}/api/liar/rooms/${params.roomCode}/decision-vote`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      playerId: params.playerId,
      choice: params.choice,
    }),
  });
  if (!res.ok) throw new Error(await parseErr(res));
}

export async function liarLiarVote(params: {
  roomCode: string;
  playerId: string;
  targetPlayerId: string;
}): Promise<void> {
  const base = liarApiBase();
  const res = await fetch(`${base}/api/liar/rooms/${params.roomCode}/liar-vote`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      playerId: params.playerId,
      targetPlayerId: params.targetPlayerId,
    }),
  });
  if (!res.ok) throw new Error(await parseErr(res));
}

export async function liarAdvanceRevealMiss(params: {
  roomCode: string;
  playerId: string;
}): Promise<void> {
  const base = liarApiBase();
  const res = await fetch(
    `${base}/api/liar/rooms/${params.roomCode}/advance-reveal-miss`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: params.playerId }),
    },
  );
  if (!res.ok) throw new Error(await parseErr(res));
}

export async function liarGuessKeyword(params: {
  roomCode: string;
  playerId: string;
  guess: string;
}): Promise<void> {
  const base = liarApiBase();
  const res = await fetch(`${base}/api/liar/rooms/${params.roomCode}/guess-keyword`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      playerId: params.playerId,
      guess: params.guess,
    }),
  });
  if (!res.ok) throw new Error(await parseErr(res));
}

export async function liarReturnToLobby(params: {
  roomCode: string;
  playerId: string;
}): Promise<void> {
  const base = liarApiBase();
  const res = await fetch(`${base}/api/liar/rooms/${params.roomCode}/return-to-lobby`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId: params.playerId }),
  });
  if (!res.ok) throw new Error(await parseErr(res));
}

export function liarSubscribeRoom(
  roomCode: string,
  onTick: (version: string) => void,
): () => void {
  const base = liarApiBase();
  const url = `${base}/api/liar/rooms/${roomCode}/stream`;
  const es = new EventSource(url);
  es.addEventListener("tick", (ev) => {
    onTick((ev as MessageEvent).data as string);
  });
  es.onerror = () => {
    /* 브라우저가 재연결 시도 */
  };
  return () => es.close();
}
