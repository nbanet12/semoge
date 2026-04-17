import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  Navigate,
  Route,
  Routes,
  useNavigate,
  useParams,
} from "react-router-dom";
import { CATCHMIND_NICKNAMES } from "../catchmind/nicknames";
import { issueNewPlayerId, loadPlayerId, savePlayerProfile } from "../game/playerProfile";
import {
  liarAdvanceRevealMiss,
  liarChat,
  liarCreateRoom,
  liarDecisionVote,
  liarFetchSubjects,
  liarGuessKeyword,
  liarJoinRoom,
  liarKickPlayer,
  liarLeaveRoom,
  liarLiarVote,
  liarListRooms,
  liarOpenDecisionVote,
  liarReady,
  liarReturnToLobby,
  liarSnapshot,
  liarSpeak,
  liarStart,
  liarSubscribeRoom,
  liarTransferHost,
} from "./liarApi";
import type {
  GamePhase,
  LiarChatRow,
  LiarPlayerRow,
  LiarRoomSnapshot,
  LiarRoomSummary,
} from "./liarTypes";
import "./liar.css";

/** 캐치마인드 닉네임 선택과 동일한 키 — 두 게임에서 같은 표시명을 공유 */
const DISPLAY_NAME_KEY = "catchmind-display-name";

function loadDisplayName(): string {
  try {
    return localStorage.getItem(DISPLAY_NAME_KEY) ?? "";
  } catch {
    return "";
  }
}

function saveDisplayName(name: string): void {
  try {
    localStorage.setItem(DISPLAY_NAME_KEY, name.trim());
  } catch {
    /* quota */
  }
}

function hashHue(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h) % 360;
}

/** 토론 채팅 전체 보기 (포털) */
function LiarChatFullModal({
  open,
  onClose,
  rows,
}: {
  open: boolean;
  onClose: () => void;
  rows: LiarChatRow[];
}): ReactNode {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div className="liar-chat-overlay" role="presentation" onClick={onClose}>
      <div
        className="liar-chat-modal"
        role="dialog"
        aria-modal="true"
        aria-label="토론 채팅 전체"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="liar-chat-modal-head">
          <h3 className="liar-chat-modal-title">토론 채팅</h3>
          <button type="button" className="liar-chat-modal-close" onClick={onClose}>
            닫기
          </button>
        </div>
        <ul className="liar-chat-modal-list">
          {rows.length === 0 ? (
            <li className="liar-muted">아직 메시지가 없습니다.</li>
          ) : (
            rows.map((row, i) => (
              <li key={`${row.atEpochMs}-${row.playerId}-${i}`} className="liar-chat-modal-line">
                <span className="liar-chat-modal-name">{row.displayName}</span>
                <span className="liar-chat-modal-text">{row.text}</span>
              </li>
            ))
          )}
        </ul>
      </div>
    </div>,
    document.body,
  );
}

/** 발언 단계: 서버 마감 시각 기준 남은 시간(모든 클라이언트 동일) */
function LiarSpeakTurnTimer({
  deadlineMs,
  label = "남은 시간",
}: {
  deadlineMs: number | null | undefined;
  /** 예: 토론 단계에서는 "토론 남은 시간" */
  label?: string;
}): ReactNode {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (deadlineMs == null || deadlineMs <= 0) return;
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [deadlineMs]);
  if (deadlineMs == null || deadlineMs <= 0) return null;
  const leftSec = Math.max(0, Math.ceil((deadlineMs - now) / 1000));
  const mm = Math.floor(leftSec / 60);
  const ss = leftSec % 60;
  return (
    <p className="liar-speak-timer" role="timer" aria-live="polite">
      {label}{" "}
      <strong>
        {mm}:{String(ss).padStart(2, "0")}
      </strong>
    </p>
  );
}

/** joinOrder 기준 앞 절반·뒤 절반 — 양쪽 도킹 */
function splitPlayersForArena(players: LiarPlayerRow[]): {
  left: LiarPlayerRow[];
  right: LiarPlayerRow[];
} {
  const sorted = [...players].sort((a, b) => a.joinOrder - b.joinOrder);
  const mid = Math.ceil(sorted.length / 2);
  return { left: sorted.slice(0, mid), right: sorted.slice(mid) };
}

function LiarIndex(): ReactNode {
  const saved = loadDisplayName().trim();
  return <Navigate to={saved ? "home" : "pick"} replace />;
}

function LiarPick(): ReactNode {
  const navigate = useNavigate();

  const pickNickname = useCallback(
    (name: string) => {
      const n = name.trim();
      if (!n) return;
      const pid = loadPlayerId() ?? issueNewPlayerId();
      savePlayerProfile(pid, n);
      saveDisplayName(n);
      navigate("/liar/home", { replace: true });
    },
    [navigate],
  );

  return (
    <div className="liar">
      <h2 className="liar-title">라이어 게임</h2>
      <p className="liar-lead">누구로 들어갈지 선택해 주세요.</p>
      <ul className="liar-nick-grid">
        {CATCHMIND_NICKNAMES.map((n) => (
          <li key={n}>
            <button
              type="button"
              className="liar-nick-btn"
              onClick={() => pickNickname(n)}
            >
              {n}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function LiarArenaAvatarCell({
  p,
  readyByPlayerId,
  compact,
  side,
  sideChatBubbles,
  phase,
  currentSpeakerPlayerId,
  viewerIsHost,
  viewerPlayerId,
  menuOpen,
  onToggleMenu,
  onKick,
  onAssignHost,
  busy,
}: {
  p: LiarPlayerRow;
  readyByPlayerId?: Record<string, boolean>;
  compact?: boolean;
  side: "left" | "right";
  /** 토론 단계: 아바타 옆 잠깐 표시되는 말풍선 — seq가 클수록 최근 메시지 */
  sideChatBubbles?: { key: string; text: string; seq?: number }[];
  phase?: GamePhase;
  currentSpeakerPlayerId?: string | null;
  viewerIsHost?: boolean;
  viewerPlayerId?: string;
  menuOpen?: boolean;
  onToggleMenu?: () => void;
  onKick?: () => void;
  onAssignHost?: () => void;
  busy?: boolean;
}): ReactNode {
  const cls =
    compact === true
      ? "liar-avatar liar-avatar--arena-compact"
      : "liar-avatar liar-avatar--arena";
  const bubbles = sideChatBubbles ?? [];
  const isSpeakTurn =
    phase === "SPEAKING" &&
    currentSpeakerPlayerId != null &&
    currentSpeakerPlayerId !== "" &&
    p.playerId === currentSpeakerPlayerId;
  return (
    <div className={`liar-arena-cell liar-arena-cell--${side}`}>
      <div className={`liar-arena-avatar-row liar-arena-avatar-row--${side}`}>
        <div className="liar-avatar-wrap" aria-label={p.host ? `${p.displayName}, 방장` : undefined}>
          <button
            type="button"
            className={[
              "liar-avatar-btn",
              viewerIsHost && viewerPlayerId && p.playerId !== viewerPlayerId
                ? "liar-avatar-btn--host"
                : "",
            ]
              .filter(Boolean)
              .join(" ")}
            disabled={!viewerIsHost || !viewerPlayerId || p.playerId === viewerPlayerId || busy}
            onClick={() => onToggleMenu?.()}
            aria-haspopup={viewerIsHost ? "menu" : undefined}
            aria-expanded={viewerIsHost ? Boolean(menuOpen) : undefined}
            aria-label={
              viewerIsHost && viewerPlayerId && p.playerId !== viewerPlayerId
                ? `${p.displayName} 관리 메뉴`
                : undefined
            }
          >
            <div
              className={cls}
              style={{ background: `hsl(${hashHue(p.playerId)} 52% 86%)` }}
            >
              <span className="liar-avatar-char">{p.displayName.charAt(0) || "?"}</span>
            </div>
          </button>
          {p.host ? (
            <span className="liar-avatar-crown" title="방장" aria-hidden>
              👑
            </span>
          ) : null}
          {isSpeakTurn ? (
            <span className="liar-avatar-turn-chip" aria-label="발언 차례">
              차례
            </span>
          ) : null}

          {menuOpen && viewerIsHost && viewerPlayerId && p.playerId !== viewerPlayerId ? (
            <div
              className={[
                "liar-host-menu",
                side === "left" ? "liar-host-menu--left" : "liar-host-menu--right",
              ].join(" ")}
              role="menu"
              aria-label={`${p.displayName} 관리`}
            >
              <button
                type="button"
                className="liar-host-menu-item liar-host-menu-item--danger"
                onClick={() => onKick?.()}
                disabled={busy}
                role="menuitem"
              >
                강퇴
              </button>
              <button
                type="button"
                className="liar-host-menu-item"
                onClick={() => onAssignHost?.()}
                disabled={busy}
                role="menuitem"
              >
                방장 임명
              </button>
            </div>
          ) : null}
        </div>
        {bubbles.length > 0 ? (
          <div
            className="liar-side-chat-stack"
            style={{
              zIndex: 15 + Math.max(...bubbles.map((b) => b.seq ?? 0)),
            }}
          >
            {bubbles.map((b) => (
              <div
                key={b.key}
                className="liar-side-chat-bubble"
                role="status"
                style={{ zIndex: b.seq ?? 0 }}
              >
                {b.text}
              </div>
            ))}
          </div>
        ) : null}
      </div>
      <span className="liar-avatar-name">{p.displayName}</span>
      {readyByPlayerId?.[p.playerId] ? (
        <span className="liar-avatar-ready">투표</span>
      ) : null}
    </div>
  );
}

function bubblesForPlayer(
  playerId: string,
  rows: { key: string; playerId: string; text: string; seq?: number }[],
): { key: string; text: string; seq?: number }[] {
  return rows
    .filter((r) => r.playerId === playerId)
    .map((r) => ({ key: r.key, text: r.text, seq: r.seq }));
}

function LiarPlayerArena({
  players,
  readyByPlayerId,
  compact,
  children,
  sideChatBubbles,
  phase,
  currentSpeakerPlayerId,
  viewerIsHost,
  viewerPlayerId,
  hostMenuPlayerId,
  setHostMenuPlayerId,
  onKickPlayer,
  onAssignHost,
  hostActionBusy,
}: {
  players: LiarPlayerRow[];
  readyByPlayerId?: Record<string, boolean>;
  compact?: boolean;
  children: ReactNode;
  sideChatBubbles?: { key: string; playerId: string; text: string; seq?: number }[];
  phase?: GamePhase;
  currentSpeakerPlayerId?: string | null;
  viewerIsHost?: boolean;
  viewerPlayerId?: string;
  hostMenuPlayerId?: string | null;
  setHostMenuPlayerId?: (id: string | null) => void;
  onKickPlayer?: (targetPlayerId: string) => void;
  onAssignHost?: (targetPlayerId: string) => void;
  hostActionBusy?: boolean;
}): ReactNode {
  const { left, right } = splitPlayersForArena(players);
  const rows = sideChatBubbles ?? [];
  return (
    <div className="liar-play-arena" aria-label="참가자와 본문">
      <div className="liar-play-dock liar-play-dock--left">
        {left.map((p) => (
          <LiarArenaAvatarCell
            key={p.playerId}
            p={p}
            readyByPlayerId={readyByPlayerId}
            compact={compact}
            side="left"
            sideChatBubbles={bubblesForPlayer(p.playerId, rows)}
            phase={phase}
            currentSpeakerPlayerId={currentSpeakerPlayerId}
            viewerIsHost={viewerIsHost}
            viewerPlayerId={viewerPlayerId}
            menuOpen={hostMenuPlayerId != null && hostMenuPlayerId === p.playerId}
            busy={hostActionBusy}
            onToggleMenu={() => {
              if (!setHostMenuPlayerId) return;
              setHostMenuPlayerId(hostMenuPlayerId === p.playerId ? null : p.playerId);
            }}
            onKick={() => {
              setHostMenuPlayerId?.(null);
              onKickPlayer?.(p.playerId);
            }}
            onAssignHost={() => {
              setHostMenuPlayerId?.(null);
              onAssignHost?.(p.playerId);
            }}
          />
        ))}
      </div>
      <div className="liar-play-center">{children}</div>
      <div className="liar-play-dock liar-play-dock--right">
        {right.map((p) => (
          <LiarArenaAvatarCell
            key={p.playerId}
            p={p}
            readyByPlayerId={readyByPlayerId}
            compact={compact}
            side="right"
            sideChatBubbles={bubblesForPlayer(p.playerId, rows)}
            phase={phase}
            currentSpeakerPlayerId={currentSpeakerPlayerId}
            viewerIsHost={viewerIsHost}
            viewerPlayerId={viewerPlayerId}
            menuOpen={hostMenuPlayerId != null && hostMenuPlayerId === p.playerId}
            busy={hostActionBusy}
            onToggleMenu={() => {
              if (!setHostMenuPlayerId) return;
              setHostMenuPlayerId(hostMenuPlayerId === p.playerId ? null : p.playerId);
            }}
            onKick={() => {
              setHostMenuPlayerId?.(null);
              onKickPlayer?.(p.playerId);
            }}
            onAssignHost={() => {
              setHostMenuPlayerId?.(null);
              onAssignHost?.(p.playerId);
            }}
          />
        ))}
      </div>
    </div>
  );
}

function phaseLabel(p: GamePhase): string {
  switch (p) {
    case "LOBBY":
      return "대기";
    case "SPEAKING":
      return "발언";
    case "DISCUSSION":
      return "토론";
    case "DECISION_VOTE":
      return "진행 투표";
    case "LIAR_VOTE":
      return "라이어 지명";
    case "REVEAL":
      return "결과 공개";
    case "LIAR_KEYWORD_GUESS":
      return "제시어 맞추기";
    case "ENDED":
      return "종료";
    default:
      return p;
  }
}

function displayNameById(players: LiarPlayerRow[], id: string | null | undefined): string {
  if (id == null || id === "") return "?";
  return players.find((p) => p.playerId === id)?.displayName ?? id;
}

/** 마지막 음절에 받침이 있으면 '은', 없으면 '는' */
function eunNeun(word: string): "은" | "는" {
  const chars = [...word];
  const last = chars[chars.length - 1];
  if (!last) return "은";
  const code = last.codePointAt(0);
  if (code == null) return "은";
  if (code >= 0xac00 && code <= 0xd7a3) {
    const jong = (code - 0xac00) % 28;
    return jong !== 0 ? "은" : "는";
  }
  return "은";
}

/** REVEAL: 공개 단계 종료까지 남은 시간 */
function LiarRevealCountdown({
  deadlineMs,
}: {
  deadlineMs: number | null | undefined;
}): ReactNode {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (deadlineMs == null || deadlineMs <= 0) return;
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [deadlineMs]);
  if (deadlineMs == null || deadlineMs <= 0) return null;
  const leftSec = Math.max(0, Math.ceil((deadlineMs - now) / 1000));
  const mm = Math.floor(leftSec / 60);
  const ss = leftSec % 60;
  return (
    <p className="liar-speak-timer liar-reveal-countdown" role="timer" aria-live="polite">
      공개까지{" "}
      <strong>
        {mm}:{String(ss).padStart(2, "0")}
      </strong>
    </p>
  );
}

const REVEAL_TYPE_MS = 38;
const REVEAL_PAUSE_MS = 520;

const GUESS_WAIT_BASE = "라이어가 제시어를 맞추는 중입니다";
const GUESS_WAIT_DOT_MS = 520;

/** 지명 공개: 타이포 연출 + 오답 시 검정 화면에서 제시어 맞추기 */
function LiarRevealDrama({
  players,
  nominatedPlayerId,
  trueLiarPlayerId,
  revealDeadlineMs,
  showCountdown,
  revealPhase,
  guessPhase,
  endedAfterKeywordGuess,
  endedGuessWon,
  endedKeyword,
  spectator,
  youLiar,
  keywordGuessDraft,
  onKeywordGuessDraftChange,
  keywordGuessBusy,
  lobbyReturnBusy,
  onSubmitKeywordGuess,
  onBackToLobby,
  onLeaveToRoomList,
  onRevealMissAnimationComplete,
}: {
  players: LiarPlayerRow[];
  nominatedPlayerId: string | null | undefined;
  trueLiarPlayerId: string | null | undefined;
  revealDeadlineMs: number | null | undefined;
  showCountdown: boolean;
  revealPhase: boolean;
  guessPhase: boolean;
  /** 지명 오답 → 제시어 맞추기 후 ENDED(성공/실패) 검정 결과 화면 */
  endedAfterKeywordGuess: boolean;
  endedGuessWon: boolean | null;
  endedKeyword: string | null;
  spectator: boolean;
  youLiar: boolean;
  keywordGuessDraft: string;
  onKeywordGuessDraftChange: (v: string) => void;
  keywordGuessBusy: boolean;
  lobbyReturnBusy: boolean;
  onSubmitKeywordGuess: () => void;
  onBackToLobby: () => void;
  onLeaveToRoomList: () => void;
  onRevealMissAnimationComplete: () => Promise<void>;
}): ReactNode {
  const nominatedName = displayNameById(players, nominatedPlayerId);
  const trueName = displayNameById(players, trueLiarPlayerId);
  const hit =
    nominatedPlayerId != null &&
    trueLiarPlayerId != null &&
    nominatedPlayerId === trueLiarPlayerId;

  const line1 = `선택된 사람은 ${nominatedName}입니다.`;
  const en = eunNeun(nominatedName);
  const line2 = hit
    ? `${nominatedName}${en} 라이어 입니다.`
    : `${nominatedName}${en} 라이어가 아닙니다.`;
  const line3 = `라이어는.... ${trueName}입니다.`;

  const [typed1, setTyped1] = useState("");
  const [typed2, setTyped2] = useState("");
  const [typed3, setTyped3] = useState("");
  const [showBlack, setShowBlack] = useState(false);
  const [blackVisible, setBlackVisible] = useState(false);
  const [showHome, setShowHome] = useState(false);
  const missAdvanceSentRef = useRef(false);
  const [guessWaitDots, setGuessWaitDots] = useState(1);

  /** 비라이어·관전: 제시어 맞추는 중 로딩 문구(점 순환) */
  useEffect(() => {
    if (!guessPhase || hit || endedAfterKeywordGuess) return;
    if (!spectator && youLiar) return;
    setGuessWaitDots(1);
    const t = window.setInterval(() => {
      setGuessWaitDots((d) => (d >= 3 ? 1 : d + 1));
    }, GUESS_WAIT_DOT_MS);
    return () => window.clearInterval(t);
  }, [guessPhase, hit, endedAfterKeywordGuess, spectator, youLiar]);

  const sleep = (ms: number, cancelled: () => boolean) =>
    new Promise<void>((resolve) => {
      window.setTimeout(() => {
        if (!cancelled()) resolve();
      }, ms);
    });

  const typeLine = async (
    full: string,
    set: (s: string) => void,
    cancelled: () => boolean,
  ) => {
    for (let i = 1; i <= full.length; i++) {
      if (cancelled()) return;
      set(full.slice(0, i));
      await sleep(REVEAL_TYPE_MS, cancelled);
    }
  };

  /** 지명 오답 + 제시어 단계 / ENDED 결과: 검정 유지 */
  useEffect(() => {
    if (hit) return;
    if (!guessPhase && !endedAfterKeywordGuess) return;
    setTyped1(line1);
    setTyped2(line2);
    setTyped3(line3);
    setShowBlack(true);
    setBlackVisible(true);
  }, [guessPhase, endedAfterKeywordGuess, hit, line1, line2, line3]);

  /** 지명 성공 REVEAL: 타이핑 연출 후 버튼 */
  useEffect(() => {
    if (!hit) return;
    if (!revealPhase || guessPhase) return;
    let cancelled = false;
    const isCancelled = () => cancelled;

    void (async () => {
      setTyped1("");
      setTyped2("");
      setTyped3("");
      setShowBlack(false);
      setBlackVisible(false);
      setShowHome(false);
      await typeLine(line1, setTyped1, isCancelled);
      if (cancelled) return;
      await sleep(REVEAL_PAUSE_MS, isCancelled);
      await typeLine(line2, setTyped2, isCancelled);
      if (cancelled) return;
      await sleep(REVEAL_PAUSE_MS, isCancelled);
      if (cancelled) return;
      await sleep(450, isCancelled);
      if (cancelled) return;
      setShowHome(true);
    })();

    return () => {
      cancelled = true;
    };
  }, [revealPhase, guessPhase, hit, line1, line2]);

  /** 지명 오답 REVEAL: 검정 + 라이어 공개 후 곧바로 서버에 제시어 단계 요청 */
  useEffect(() => {
    if (hit || guessPhase) return;
    if (!revealPhase) return;
    missAdvanceSentRef.current = false;
    let cancelled = false;
    const isCancelled = () => cancelled;

    void (async () => {
      setTyped1("");
      setTyped2("");
      setTyped3("");
      setShowBlack(false);
      setBlackVisible(false);
      setShowHome(false);
      await typeLine(line1, setTyped1, isCancelled);
      if (cancelled) return;
      await sleep(REVEAL_PAUSE_MS, isCancelled);
      await typeLine(line2, setTyped2, isCancelled);
      if (cancelled) return;
      await sleep(REVEAL_PAUSE_MS, isCancelled);
      await sleep(450, isCancelled);
      if (cancelled) return;
      setShowBlack(true);
      await sleep(200, isCancelled);
      if (cancelled) return;
      setBlackVisible(true);
      await sleep(700, isCancelled);
      if (cancelled) return;
      await typeLine(line3, setTyped3, isCancelled);
      if (cancelled) return;
      await sleep(500, isCancelled);
      if (cancelled) return;
      if (missAdvanceSentRef.current) return;
      missAdvanceSentRef.current = true;
      try {
        await onRevealMissAnimationComplete();
      } catch {
        missAdvanceSentRef.current = false;
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [revealPhase, guessPhase, hit, line1, line2, line3, onRevealMissAnimationComplete]);

  if (nominatedPlayerId == null || nominatedPlayerId === "") {
    return null;
  }

  const blackOverlayOn =
    !hit &&
    (guessPhase ||
      endedAfterKeywordGuess ||
      (showBlack && blackVisible));

  return (
    <div className="liar-reveal-drama">
      {showCountdown && (
        <LiarRevealCountdown deadlineMs={revealDeadlineMs} />
      )}
      <div
        className={[
          "liar-reveal-drama-stage",
          blackOverlayOn ? "liar-reveal-drama-stage--behind-black" : "",
        ]
          .filter(Boolean)
          .join(" ")}
        aria-live="polite"
      >
        <p className="liar-reveal-drama-line liar-reveal-drama-line--1">{typed1}</p>
        <p
          className={[
            "liar-reveal-drama-line",
            "liar-reveal-drama-line--2",
            hit ? "liar-reveal-drama-line--hit" : "liar-reveal-drama-line--miss",
          ]
            .filter(Boolean)
            .join(" ")}
        >
          {typed2}
        </p>
      </div>

      {showHome && hit && (
        <div className="liar-reveal-drama-actions">
          {spectator ? (
            <p className="liar-muted liar-ended-screen-spec">
              관전 중에는 대기 화면으로 돌아갈 수 없습니다.
            </p>
          ) : (
            <>
              <button
                type="button"
                className="liar-primary liar-reveal-home-btn"
                onClick={onBackToLobby}
              >
                메인으로 돌아가기
              </button>
              <p className="liar-reveal-home-hint">
              </p>
            </>
          )}
        </div>
      )}

      {blackOverlayOn &&
        createPortal(
          <div
            className={[
              "liar-reveal-black",
              guessPhase || endedAfterKeywordGuess || blackVisible
                ? "liar-reveal-black--on"
                : "",
            ]
              .filter(Boolean)
              .join(" ")}
            role="dialog"
            aria-modal="true"
            aria-label={
              endedAfterKeywordGuess
                ? "게임 결과"
                : guessPhase
                  ? "제시어 맞추기"
                  : "라이어 공개"
            }
          >
            <div
              className={[
                "liar-reveal-black-inner",
                guessPhase || endedAfterKeywordGuess
                  ? "liar-reveal-black-inner--guess"
                  : "",
              ]
                .filter(Boolean)
                .join(" ")}
            >
              <p className="liar-reveal-black-text">{typed3}</p>
              {endedAfterKeywordGuess ? (
                <>
                  {endedGuessWon === true ? (
                    <p className="liar-reveal-black-wait" role="status">
                      라이어가 제시어를 맞췄습니다.
                    </p>
                  ) : (
                    <>
                      <p className="liar-reveal-black-wait" role="status">
                        라이어가 제시어를 맞추지 못했습니다.
                      </p>
                      {endedKeyword != null && endedKeyword !== "" ? (
                        <p
                          className="liar-reveal-black-wait liar-reveal-black-wait--keyword"
                          role="status"
                        >
                          제시어는 「{endedKeyword}」입니다.
                        </p>
                      ) : (
                        <p className="liar-reveal-black-wait liar-reveal-black-wait--muted">
                          제시어를 확인할 수 없습니다.
                        </p>
                      )}
                    </>
                  )}
                  <div className="liar-reveal-black-guess-actions">
                    {spectator ? (
                      <button
                        type="button"
                        className="liar-reveal-black-home-btn"
                        onClick={onLeaveToRoomList}
                      >
                        로비로 나가기
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="liar-reveal-black-home-btn"
                          disabled={lobbyReturnBusy}
                          onClick={onBackToLobby}
                        >
                          메인으로 돌아가기
                        </button>
                        <p className="liar-reveal-black-ended-hint">
                          이 방의 처음 화면(주제 선택)으로 돌아가요.
                        </p>
                      </>
                    )}
                  </div>
                </>
              ) : guessPhase ? (
                <>
                  {!spectator && youLiar ? (
                    <div className="liar-reveal-black-guess-liar">
                      <p className="liar-reveal-black-wait liar-reveal-black-wait--liar">
                        라이어는 제시어를 맞추세요.
                      </p>
                      <div className="liar-reveal-black-guess-row">
                        <input
                          className="liar-reveal-black-input"
                          value={keywordGuessDraft}
                          onChange={(e) => onKeywordGuessDraftChange(e.target.value)}
                          maxLength={80}
                          placeholder="제시어 입력"
                          onKeyDown={(e) => {
                            if (e.key !== "Enter" || e.shiftKey) return;
                            if (e.nativeEvent.isComposing) return;
                            e.preventDefault();
                            e.stopPropagation();
                            onSubmitKeywordGuess();
                          }}
                        />
                        <button
                          type="button"
                          className="liar-reveal-black-submit"
                          disabled={
                            keywordGuessBusy || keywordGuessDraft.trim() === ""
                          }
                          onClick={onSubmitKeywordGuess}
                        >
                          제출
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="liar-reveal-black-wait" role="status">
                      {`${GUESS_WAIT_BASE}${".".repeat(guessWaitDots)}`}
                    </p>
                  )}
                </>
              ) : null}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

/** ENDED: 최종 문구 + 같은 방 로비로 복귀 */
function LiarEndedScreen({
  players,
  nominatedPlayerId,
  trueLiarPlayerId,
  liarKeywordGuessWon,
  keyword,
  spectator,
  lobbyReturnBusy,
  onBackToLobby,
}: {
  players: LiarPlayerRow[];
  nominatedPlayerId?: string | null;
  trueLiarPlayerId?: string | null;
  liarKeywordGuessWon?: boolean | null;
  keyword: string | null;
  spectator: boolean;
  lobbyReturnBusy: boolean;
  onBackToLobby: () => void;
}): ReactNode {
  const nominatedName = displayNameById(players, nominatedPlayerId);
  const hitVote =
    nominatedPlayerId != null &&
    trueLiarPlayerId != null &&
    nominatedPlayerId === trueLiarPlayerId;

  let title: string;
  let detail: string | null = null;
  if (liarKeywordGuessWon === true) {
    title = "라이어가 제시어를 맞췄습니다.";
  } else if (liarKeywordGuessWon === false) {
    title = "라이어가 제시어를 맞추지 못했습니다.";
    detail =
      keyword != null && keyword !== ""
        ? `제시어는 「${keyword}」입니다.`
        : "제시어를 확인할 수 없습니다.";
  } else if (hitVote) {
    title = "라이어를 찾아냈습니다!";
    const en = eunNeun(nominatedName);
    detail = `${nominatedName}${en} 라이어가 입니다.`;
  } else {
    title = "게임이 종료되었습니다.";
  }

  return (
    <div className="liar-ended-screen" role="status">
      <p className="liar-ended-screen-title">{title}</p>
      {detail ? <p className="liar-ended-screen-detail">{detail}</p> : null}
      {spectator ? (
        <p className="liar-muted liar-ended-screen-spec">
          관전 중에는 대기 화면으로 돌아갈 수 없습니다.
        </p>
      ) : (
        <>
          <button
            type="button"
            className="liar-primary liar-ended-screen-btn"
            disabled={lobbyReturnBusy}
            onClick={onBackToLobby}
          >
            메인으로 돌아가기
          </button>
          <p className="liar-reveal-home-hint">
          </p>
        </>
      )}
    </div>
  );
}

function LiarHome(): ReactNode {
  const navigate = useNavigate();
  const displayName = loadDisplayName().trim();
  const [roomNameDraft, setRoomNameDraft] = useState("");
  const [roomList, setRoomList] = useState<LiarRoomSummary[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [createModalOpen, setCreateModalOpen] = useState(false);

  const playerId = loadPlayerId();

  const refreshRoomList = useCallback(async () => {
    try {
      const list = await liarListRooms();
      setRoomList(list);
    } catch {
      /* 서버 없음 등 */
    }
  }, []);

  useEffect(() => {
    void refreshRoomList();
    const t = setInterval(() => void refreshRoomList(), 5000);
    const onFocus = () => void refreshRoomList();
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(t);
      window.removeEventListener("focus", onFocus);
    };
  }, [refreshRoomList]);

  useEffect(() => {
    if (!createModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) setCreateModalOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [createModalOpen, busy]);

  if (!displayName) {
    return <Navigate to="/liar/pick" replace />;
  }

  if (!playerId) {
    return <Navigate to="/liar/pick" replace />;
  }

  const createRoom = async () => {
    setErr(null);
    setBusy(true);
    try {
      const res = await liarCreateRoom({
        displayName,
        playerId,
        roomName: roomNameDraft.trim(),
      });
      navigate(`/liar/room/${res.roomCode}`, { replace: true });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "방을 만들지 못했습니다.");
    } finally {
      setBusy(false);
    }
  };

  const joinRoom = async (code: string) => {
    const c = code.trim().toUpperCase();
    if (!c) return;
    setErr(null);
    setBusy(true);
    try {
      await liarJoinRoom({ roomCode: c, displayName, playerId });
      navigate(`/liar/room/${c}`, { replace: true });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "입장하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="liar liar--home">
      <header className="liar-bar">
        <span className="liar-me">{displayName}</span>
        <button
          type="button"
          className="liar-link"
          onClick={() => navigate("/liar/pick")}
        >
          닉 변경
        </button>
      </header>
      <h2 className="liar-title">로비</h2>
      <p className="liar-lead">목록에서 방에 입장하거나 새 방을 만들 수 있어요.</p>
      {err && <p className="liar-error">{err}</p>}

      <section className="liar-section">
        <div className="liar-section-head">
          <h3 className="liar-subtitle">열린 방</h3>
          <div className="liar-home-toolbar">
            <button
              type="button"
              className="liar-link liar-link--small"
              onClick={() => void refreshRoomList()}
            >
              새로고침
            </button>
            <button
              type="button"
              className="liar-primary liar-home-create-open"
              disabled={busy}
              onClick={() => {
                setErr(null);
                setCreateModalOpen(true);
              }}
            >
              방 만들기
            </button>
          </div>
        </div>
        {roomList.length === 0 ? (
          <p className="liar-muted">아직 열린 방이 없습니다.</p>
        ) : (
          <ul className="liar-room-list">
            {roomList.map((r) => (
              <li key={r.code}>
                <button
                  type="button"
                  className="liar-room-card"
                  disabled={busy}
                  onClick={() => void joinRoom(r.code)}
                >
                  <span className="liar-room-card-title">{r.roomName}</span>
                  <span className="liar-room-card-meta">
                    {r.code} · {phaseLabel(r.phase)} · 플레이어 {r.playerCount}명
                    {r.spectatorCount > 0
                      ? ` · 관전 ${r.spectatorCount}`
                      : ""}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {createModalOpen &&
        createPortal(
          <div
            className="liar-modal-overlay"
            role="presentation"
            onClick={() => {
              if (!busy) setCreateModalOpen(false);
            }}
          >
            <div
              className="liar-modal-card"
              role="dialog"
              aria-modal="true"
              aria-labelledby="liar-create-room-heading"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="liar-chat-modal-head">
                <h3 id="liar-create-room-heading" className="liar-chat-modal-title">
                  방 만들기
                </h3>
                <button
                  type="button"
                  className="liar-chat-modal-close"
                  disabled={busy}
                  onClick={() => setCreateModalOpen(false)}
                >
                  닫기
                </button>
              </div>
              <div className="liar-modal-body">
                <label className="liar-label" htmlFor="liar-room-title-modal">
                  방 이름
                </label>
                <input
                  id="liar-room-title-modal"
                  className="liar-input"
                  value={roomNameDraft}
                  onChange={(e) => setRoomNameDraft(e.target.value)}
                  placeholder="예: 금요일 밤 라이어"
                  maxLength={40}
                  autoFocus
                />
              </div>
              <div className="liar-modal-actions">
                <button
                  type="button"
                  className="liar-secondary"
                  disabled={busy}
                  onClick={() => setCreateModalOpen(false)}
                >
                  취소
                </button>
                <button
                  type="button"
                  className="liar-primary"
                  disabled={busy}
                  onClick={() => void createRoom()}
                >
                  만들기
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

function LiarRoom(): ReactNode {
  const { code: roomCode = "" } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const displayName = loadDisplayName().trim();
  const playerId = loadPlayerId() ?? "";

  const [snap, setSnap] = useState<LiarRoomSnapshot | null>(null);
  const [subjects, setSubjects] = useState<string[]>([]);
  const [voteBusy, setVoteBusy] = useState(false);
  const [extVoteBusy, setExtVoteBusy] = useState(false);
  const [speakDraft, setSpeakDraft] = useState("");
  const [chatDraft, setChatDraft] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [discussionSideBubbles, setDiscussionSideBubbles] = useState<
    { key: string; playerId: string; text: string; seq: number }[]
  >([]);
  const discussionChatSeenRef = useRef<number | null>(null);
  const discussionBubbleSeqRef = useRef(0);
  const [lobbySideBubbles, setLobbySideBubbles] = useState<
    { key: string; playerId: string; text: string; seq: number }[]
  >([]);
  const lobbyChatSeenRef = useRef<number | null>(null);
  const lobbyBubbleSeqRef = useRef(0);
  const [chatFullOpen, setChatFullOpen] = useState(false);
  const chatSendingRef = useRef(false);
  /** LIAR_VOTE: 서버 전송 전 지목 후보(확정 버튼 전까지 변경 가능) */
  const [liarVotePick, setLiarVotePick] = useState<string | null>(null);
  const liarVotePrevPhaseRef = useRef<GamePhase | undefined>(undefined);
  const [keywordGuessDraft, setKeywordGuessDraft] = useState("");
  const [keywordGuessBusy, setKeywordGuessBusy] = useState(false);
  const [lobbyReturnBusy, setLobbyReturnBusy] = useState(false);
  const keywordGuessPhaseEnteredRef = useRef(false);
  const [hostMenuPlayerId, setHostMenuPlayerId] = useState<string | null>(null);
  const [hostActionBusy, setHostActionBusy] = useState(false);

  const leaveToRoomList = useCallback(async () => {
    if (!playerId || !roomCode.trim()) {
      navigate("/liar/home", { replace: true });
      return;
    }
    try {
      await liarLeaveRoom({ roomCode: roomCode.trim(), playerId });
    } catch {
      /* ignore */
    } finally {
      navigate("/liar/home", { replace: true });
    }
  }, [navigate, playerId, roomCode]);

  const refresh = useCallback(async () => {
    if (!roomCode.trim() || !playerId) return;
    try {
      const s = await liarSnapshot(roomCode.trim(), playerId);
      setSnap(s);
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "상태를 불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }, [roomCode, playerId]);

  useEffect(() => {
    if (!displayName.trim() || !playerId) return;
    void refresh();
  }, [displayName, playerId, refresh]);

  // 강퇴/퇴장 등으로 방에서 제외되면 방 목록으로 이동
  useEffect(() => {
    if (!snap) return;
    if (!playerId || !roomCode.trim()) return;
    const inSeat = snap.players.some((p) => p.playerId === playerId);
    const inSpectator = snap.spectators.some((p) => p.playerId === playerId);
    if (!inSeat && !inSpectator) {
      navigate("/liar/home", { replace: true });
    }
  }, [snap, playerId, roomCode, navigate]);

  useEffect(() => {
    if (!roomCode.trim() || !playerId) return;
    const unsub = liarSubscribeRoom(roomCode.trim(), () => {
      void refresh();
    });
    return unsub;
  }, [roomCode, playerId, refresh]);

  const returnToRoomLobby = useCallback(async () => {
    if (!playerId || !roomCode.trim()) return;
    setErr(null);
    setLobbyReturnBusy(true);
    try {
      await liarReturnToLobby({ roomCode: roomCode.trim(), playerId });
      await refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "돌아가지 못했습니다.");
    } finally {
      setLobbyReturnBusy(false);
    }
  }, [playerId, roomCode, refresh]);

  const advanceRevealMissAfterAnimation = useCallback(async () => {
    if (!playerId || !roomCode.trim()) return;
    await liarAdvanceRevealMiss({ roomCode: roomCode.trim(), playerId });
    await refresh();
  }, [playerId, roomCode, refresh]);

  const handleRevealMissComplete = useCallback(async () => {
    try {
      await advanceRevealMissAfterAnimation();
    } catch (e) {
      setErr(
        e instanceof Error ? e.message : "다음 단계로 넘어가지 못했습니다.",
      );
      throw e;
    }
  }, [advanceRevealMissAfterAnimation]);

  const submitKeywordGuess = useCallback(async () => {
    const g = keywordGuessDraft.trim();
    if (!g || !playerId || !roomCode.trim() || keywordGuessBusy) return;
    setErr(null);
    setKeywordGuessBusy(true);
    try {
      await liarGuessKeyword({ roomCode: roomCode.trim(), playerId, guess: g });
      await refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "제출하지 못했습니다.");
    } finally {
      setKeywordGuessBusy(false);
    }
  }, [keywordGuessDraft, playerId, roomCode, keywordGuessBusy, refresh]);

  useEffect(() => {
    if (snap?.phase !== "LIAR_KEYWORD_GUESS") {
      keywordGuessPhaseEnteredRef.current = false;
      return;
    }
    if (!keywordGuessPhaseEnteredRef.current) {
      keywordGuessPhaseEnteredRef.current = true;
      setKeywordGuessDraft("");
    }
  }, [snap?.phase]);

  useEffect(() => {
    const rta = Boolean(snap?.you.returnedToLobbyAfterGame);
    if (snap?.phase !== "LOBBY" && !rta) return;
    void (async () => {
      try {
        const list = await liarFetchSubjects();
        setSubjects(list);
      } catch {
        /* ignore */
      }
    })();
  }, [snap?.phase, snap?.you.returnedToLobbyAfterGame]);

  /** 토론: 새 채팅만 아바타 옆 말풍선으로 표시 후 3초 뒤 제거 */
  useEffect(() => {
    if (snap?.phase !== "DISCUSSION") {
      discussionChatSeenRef.current = null;
      discussionBubbleSeqRef.current = 0;
      setDiscussionSideBubbles([]);
      return;
    }
    const chat = snap.chat;
    if (discussionChatSeenRef.current === null) {
      discussionChatSeenRef.current = chat.length;
      return;
    }
    if (chat.length > discussionChatSeenRef.current) {
      const newRows = chat.slice(discussionChatSeenRef.current);
      for (let i = 0; i < newRows.length; i++) {
        const row = newRows[i]!;
        const key = `dc-${row.atEpochMs}-${row.playerId}-${discussionChatSeenRef.current + i}-${row.text.slice(0, 16)}`;
        const seq = ++discussionBubbleSeqRef.current;
        setDiscussionSideBubbles((prev) => {
          const mine = prev.filter((b) => b.playerId === row.playerId);
          const others = prev.filter((b) => b.playerId !== row.playerId);
          const keepMine = mine.slice(Math.max(0, mine.length - 2)); // 기존 2개만 유지 → 새로 1개 추가 = 최대 3
          return [...others, ...keepMine, { key, playerId: row.playerId, text: row.text, seq }];
        });
        window.setTimeout(() => {
          setDiscussionSideBubbles((prev) => prev.filter((b) => b.key !== key));
        }, 4500);
      }
    }
    discussionChatSeenRef.current = chat.length;
  }, [snap?.phase, snap?.chat]);

  /** 로비: 새 채팅만 아바타 옆 말풍선으로 표시 후 3초 뒤 제거 */
  useEffect(() => {
    const rta = Boolean(snap?.you.returnedToLobbyAfterGame);
    if (snap?.phase !== "LOBBY" && !rta) {
      lobbyChatSeenRef.current = null;
      lobbyBubbleSeqRef.current = 0;
      setLobbySideBubbles([]);
      return;
    }
    if (!snap) return;
    const chat = snap.chat;
    if (lobbyChatSeenRef.current === null) {
      lobbyChatSeenRef.current = chat.length;
      return;
    }
    if (chat.length > lobbyChatSeenRef.current) {
      const newRows = chat.slice(lobbyChatSeenRef.current);
      for (let i = 0; i < newRows.length; i++) {
        const row = newRows[i]!;
        const key = `lc-${row.atEpochMs}-${row.playerId}-${lobbyChatSeenRef.current + i}-${row.text.slice(0, 16)}`;
        const seq = ++lobbyBubbleSeqRef.current;
        setLobbySideBubbles((prev) => {
          const mine = prev.filter((b) => b.playerId === row.playerId);
          const others = prev.filter((b) => b.playerId !== row.playerId);
          const keepMine = mine.slice(Math.max(0, mine.length - 2)); // 최대 3개
          return [...others, ...keepMine, { key, playerId: row.playerId, text: row.text, seq }];
        });
        window.setTimeout(() => {
          setLobbySideBubbles((prev) => prev.filter((b) => b.key !== key));
        }, 4500);
      }
    }
    lobbyChatSeenRef.current = chat.length;
  }, [snap?.phase, snap?.you.returnedToLobbyAfterGame, snap?.chat]);

  useEffect(() => {
    if (snap?.phase !== "DISCUSSION") setChatFullOpen(false);
  }, [snap?.phase]);

  useEffect(() => {
    if (!snap) return;
    const phase = snap.phase;
    const prev = liarVotePrevPhaseRef.current;
    liarVotePrevPhaseRef.current = phase;
    if (phase === "LIAR_VOTE" && prev !== "LIAR_VOTE") {
      const voted = snap.liarVotes?.[playerId];
      if (voted == null) setLiarVotePick(null);
    }
  }, [snap, playerId]);

  const host = snap && snap.hostPlayerId === playerId;
  const viewerIsHost = Boolean(host && !snap?.spectator);

  useEffect(() => {
    // 단계 변경 등으로 UI가 바뀌면 메뉴 닫기
    setHostMenuPlayerId(null);
  }, [snap?.phase, snap?.version]);

  const kickPlayer = useCallback(
    async (targetPlayerId: string) => {
      if (!snap || !viewerIsHost || hostActionBusy) return;
      setErr(null);
      setHostActionBusy(true);
      try {
        await liarKickPlayer({
          roomCode: roomCode.trim(),
          playerId,
          targetPlayerId,
        });
        await refresh();
      } catch (e) {
        setErr(e instanceof Error ? e.message : "강퇴에 실패했습니다.");
      } finally {
        setHostActionBusy(false);
      }
    },
    [snap, viewerIsHost, hostActionBusy, roomCode, playerId, refresh],
  );

  const assignHost = useCallback(
    async (targetPlayerId: string) => {
      if (!snap || !viewerIsHost || hostActionBusy) return;
      setErr(null);
      setHostActionBusy(true);
      try {
        await liarTransferHost({
          roomCode: roomCode.trim(),
          playerId,
          targetPlayerId,
        });
        await refresh();
      } catch (e) {
        setErr(e instanceof Error ? e.message : "방장 임명에 실패했습니다.");
      } finally {
        setHostActionBusy(false);
      }
    },
    [snap, viewerIsHost, hostActionBusy, roomCode, playerId, refresh],
  );

  const liarMissVoteFlow =
    snap != null &&
    snap.nominatedPlayerId != null &&
    snap.trueLiarPlayerId != null &&
    snap.nominatedPlayerId !== snap.trueLiarPlayerId;

  const voteSubject = async (subject: string) => {
    const s = subject.trim();
    if (!s || !playerId || snap?.spectator) return;
    setErr(null);
    setVoteBusy(true);
    try {
      await liarReady({
        roomCode: roomCode.trim(),
        playerId,
        subject: s,
      });
      await refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "투표에 실패했습니다.");
    } finally {
      setVoteBusy(false);
    }
  };

  const start = async () => {
    if (!playerId) return;
    setErr(null);
    try {
      await liarStart({ roomCode: roomCode.trim(), playerId });
      await refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "시작에 실패했습니다.");
    }
  };

  const speak = async () => {
    const t = speakDraft.trim();
    if (!t || !playerId) return;
    setErr(null);
    try {
      await liarSpeak({
        roomCode: roomCode.trim(),
        playerId,
        text: t,
      });
      setSpeakDraft("");
      await refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "발언에 실패했습니다.");
    }
  };

  const chat = async () => {
    if (chatSendingRef.current) return;
    chatSendingRef.current = true;
    try {
      const t = chatDraft.trim();
      if (!t || !playerId) return;
      setErr(null);
      await liarChat({
        roomCode: roomCode.trim(),
        playerId,
        text: t,
      });
      setChatDraft("");
      await refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "채팅에 실패했습니다.");
    } finally {
      chatSendingRef.current = false;
    }
  };

  const openDecisionVotePhase = async () => {
    if (!playerId) return;
    setErr(null);
    setExtVoteBusy(true);
    try {
      await liarOpenDecisionVote({ roomCode: roomCode.trim(), playerId });
      await refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "투표를 열지 못했습니다.");
    } finally {
      setExtVoteBusy(false);
    }
  };

  const submitDecisionVote = async (choice: "MORE_SPEAK" | "END_GAME") => {
    if (!playerId || !snap || snap.spectator) return;
    setErr(null);
    setExtVoteBusy(true);
    try {
      await liarDecisionVote({ roomCode: roomCode.trim(), playerId, choice });
      await refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "투표에 실패했습니다.");
    } finally {
      setExtVoteBusy(false);
    }
  };

  const submitLiarVote = async (targetPlayerId: string) => {
    if (!playerId || !snap || snap.spectator) return;
    setErr(null);
    setExtVoteBusy(true);
    try {
      await liarLiarVote({
        roomCode: roomCode.trim(),
        playerId,
        targetPlayerId,
      });
      await refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "지명 투표에 실패했습니다.");
    } finally {
      setExtVoteBusy(false);
    }
  };

  if (!displayName.trim() || !playerId) {
    return <Navigate to="/liar/pick" replace />;
  }

  if (!roomCode.trim()) {
    return <Navigate to="/liar/home" replace />;
  }

  const roomTitle = snap?.roomName?.trim() || "라이어 방";

  const returnedToLobbyAfterGame = Boolean(snap?.you.returnedToLobbyAfterGame);
  const showLobbyLike =
    snap?.phase === "LOBBY" || returnedToLobbyAfterGame;
  const transitioningToLobby =
    returnedToLobbyAfterGame && snap != null && snap.phase !== "LOBBY";

  const voteCounts = snap?.subjectVoteCounts ?? {};
  const notVotedPlayers =
    snap && showLobbyLike
      ? snap.players.filter((p) => !snap.readyByPlayerId[p.playerId])
      : [];
  const allVotedLobby =
    !!snap &&
    snap.players.length > 0 &&
    snap.players.every((p) => snap.readyByPlayerId[p.playerId]);

  const decisionVotesMap = snap?.decisionVotes ?? {};
  const moreSpeakCount = Object.values(decisionVotesMap).filter((v) => v === "MORE_SPEAK")
    .length;
  const endGameCount = Object.values(decisionVotesMap).filter((v) => v === "END_GAME").length;
  const liarVotesMap = snap?.liarVotes ?? {};
  const liarTally: Record<string, number> = {};
  for (const t of Object.values(liarVotesMap)) {
    liarTally[t] = (liarTally[t] ?? 0) + 1;
  }
  const notDecisionVoted =
    snap && snap.phase === "DECISION_VOTE"
      ? snap.players.filter((p) => decisionVotesMap[p.playerId] == null)
      : [];
  const notLiarVoted =
    snap && snap.phase === "LIAR_VOTE"
      ? snap.players.filter((p) => liarVotesMap[p.playerId] == null)
      : [];

  return (
    <div
      className={[
        "liar liar--room",
        snap?.phase === "DISCUSSION" ? "liar--room-discussion" : "",
        snap?.phase === "DISCUSSION" && !snap.spectator
          ? "liar--room-discussion--composer"
          : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <header className="liar-bar liar-room-top">
        <div className="liar-room-head-text">
          <span className="liar-room-code">{roomCode.trim()}</span>
          <span className="liar-room-title">{roomTitle}</span>
        </div>
        <div className="liar-room-top-right">
          <button
            type="button"
            className="liar-link"
            onClick={() => void leaveToRoomList()}
          >
            ← 로비
          </button>
          <span className="liar-room-me">{displayName}</span>
        </div>
      </header>

      {snap?.phase === "SPEAKING" && snap.you.canSpeak && !snap.spectator && (
        <div className="liar-toast liar-toast--persistent" role="status">
          당신이 발언할 차례입니다
        </div>
      )}

      {loading && !snap && <p className="liar-muted">불러오는 중…</p>}
      {err && <p className="liar-error">{err}</p>}

      {snap && (
        <>
          <p className="liar-phase">
            단계:{" "}
            <strong>
              {transitioningToLobby
                ? "대기 (다음 게임 준비)"
                : phaseLabel(snap.phase)}
            </strong>
            {snap.spectator && " · 관전"}
          </p>

          {transitioningToLobby && (
            <p className="liar-muted liar-lobby-wait-all" role="status">
              다른 참가자가 모두 돌아가기를 누르면 전원이 함께 주제 선택 화면으로 넘어갑니다.
              지금은 먼저 주제를 골라 둘 수 있어요.
            </p>
          )}

          {showLobbyLike && (
            <div className="liar-lobby-pending" aria-live="polite">
              {notVotedPlayers.length > 0 ? (
                <>
                  <span className="liar-lobby-pending-label">아직 투표 안 함</span>
                  <span className="liar-lobby-pending-names">
                    {notVotedPlayers.map((p) => p.displayName).join(" · ")}
                  </span>
                </>
              ) : snap.players.length > 0 ? (
                <span className="liar-lobby-pending-done">모두 투표했어요!</span>
              ) : (
                <span className="liar-muted">참가자를 기다리는 중…</span>
              )}
            </div>
          )}

          {showLobbyLike && (
            <section className="liar-section liar-section--lobby">
              <LiarPlayerArena
                players={snap.players}
                readyByPlayerId={snap.readyByPlayerId}
                sideChatBubbles={lobbySideBubbles}
                viewerIsHost={viewerIsHost}
                viewerPlayerId={playerId}
                hostMenuPlayerId={hostMenuPlayerId}
                setHostMenuPlayerId={setHostMenuPlayerId}
                onKickPlayer={(id) => void kickPlayer(id)}
                onAssignHost={(id) => void assignHost(id)}
                hostActionBusy={hostActionBusy}
              >
                <div className="liar-subject-vote">
                  <h3 className="liar-subtitle liar-subtitle--center">주제 투표</h3>
                  <p className="liar-muted liar-subject-vote-hint">
                    {snap.spectator
                      ? "관전 중에는 투표할 수 없어요."
                      : "원하는 주제 카드를 눌러 주세요."}
                  </p>
                  <div className="liar-subject-grid">
                    {subjects.map((s) => {
                      const count = voteCounts[s] ?? 0;
                      const mine = snap.you.selectedSubject === s;
                      return (
                        <button
                          key={s}
                          type="button"
                          className={[
                            "liar-subject-card",
                            mine ? "liar-subject-card--mine" : "",
                          ]
                            .filter(Boolean)
                            .join(" ")}
                          disabled={snap.spectator || voteBusy}
                          onClick={() => void voteSubject(s)}
                        >
                          <span className="liar-subject-card-label">{s}</span>
                          <span className="liar-subject-card-count" aria-label={`${s} 득표 ${count}표`}>
                            {count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  {/* 방장/참가자 동일 높이 → 스크롤바 유무로 카드 열 수가 달라지지 않게 함 */}
                  <div className="liar-actions liar-actions--start">
                    {host ? (
                      <button
                        type="button"
                        className={[
                          allVotedLobby ? "liar-primary" : "liar-secondary",
                          allVotedLobby ? "liar-start-glow" : "",
                        ]
                          .filter(Boolean)
                          .join(" ")}
                        disabled={snap.phase !== "LOBBY" || !allVotedLobby}
                        onClick={() => void start()}
                      >
                        게임 시작
                      </button>
                    ) : (
                      <span className="liar-lobby-start-filler" aria-hidden="true" />
                    )}
                  </div>
                </div>
              </LiarPlayerArena>
            </section>
          )}

          {showLobbyLike && !snap.spectator && (
            <div className="liar-chat-fixed liar-chat-fixed--lobby">
              <div className="liar-chat-fixed-inner">
                <input
                  className="liar-input liar-input--grow"
                  value={chatDraft}
                  onChange={(e) => setChatDraft(e.target.value)}
                  placeholder="채팅"
                  maxLength={500}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter" || e.shiftKey) return;
                    if (e.nativeEvent.isComposing) return;
                    e.preventDefault();
                    e.stopPropagation();
                    void chat();
                  }}
                />
                <button
                  type="button"
                  className="liar-primary liar-lobby-chat-send"
                  onClick={() => void chat()}
                >
                  보내기
                </button>
              </div>
            </div>
          )}

          {snap.phase === "DISCUSSION" && host && (
            <section className="liar-section liar-section--host-next">
              <button
                type="button"
                className="liar-primary"
                disabled={extVoteBusy}
                onClick={() => void openDecisionVotePhase()}
              >
                지금 바로 투표 시작
              </button>
              <p className="liar-muted liar-section--host-next-hint">
                3분이 지나면 자동으로 진행 투표가 열립니다. 끝내고 싶을 때만 미리 시작할 수
                있어요.
              </p>
            </section>
          )}

          {!returnedToLobbyAfterGame &&
            (snap.phase === "SPEAKING" ||
            snap.phase === "DISCUSSION" ||
            snap.phase === "DECISION_VOTE" ||
            snap.phase === "LIAR_VOTE" ||
            snap.phase === "REVEAL" ||
            snap.phase === "LIAR_KEYWORD_GUESS" ||
            snap.phase === "ENDED") && (
            <>
              <section className="liar-section liar-section--hints">
                {snap.winningSubject ? (
                  <p className="liar-keyword">
                    카테고리: <strong>{snap.winningSubject}</strong>
                    {snap.you.keyword &&
                    (!snap.you.liar ||
                      snap.phase === "REVEAL" ||
                      snap.phase === "ENDED") ? (
                      <>
                        {" · "}
                        키워드: <strong>{snap.you.keyword}</strong>
                      </>
                    ) : null}
                  </p>
                ) : null}
                {snap.you.liarMessage ? (
                  <p className="liar-hint liar-hint--liar">{snap.you.liarMessage}</p>
                ) : null}
              </section>

              <LiarPlayerArena
                players={snap.players}
                compact
                phase={snap.phase}
                currentSpeakerPlayerId={snap.currentSpeakerPlayerId}
                sideChatBubbles={
                  snap.phase === "DISCUSSION" ? discussionSideBubbles : undefined
                }
                viewerIsHost={viewerIsHost}
                viewerPlayerId={playerId}
                hostMenuPlayerId={hostMenuPlayerId}
                setHostMenuPlayerId={setHostMenuPlayerId}
                onKickPlayer={(id) => void kickPlayer(id)}
                onAssignHost={(id) => void assignHost(id)}
                hostActionBusy={hostActionBusy}
              >
                <section
                  key={`stage-${snap.phase}`}
                  className="liar-section liar-section--stage liar-section--stage--arena"
                >
                  {snap.phase !== "DISCUSSION" && (
                    <h3 className="liar-subtitle liar-subtitle--center">
                      {snap.phase === "SPEAKING"
                        ? "발언"
                        : snap.phase === "DECISION_VOTE"
                          ? "다음 진행 투표"
                          : snap.phase === "LIAR_VOTE"
                            ? "라이어 지명"
                            : snap.phase === "REVEAL"
                              ? "결과 공개"
                              : snap.phase === "LIAR_KEYWORD_GUESS"
                                ? "제시어 맞추기"
                                : "게임 종료"}
                    </h3>
                  )}
                  {snap.phase === "SPEAKING" && (
                    <LiarSpeakTurnTimer deadlineMs={snap.speakTurnDeadlineEpochMs} />
                  )}
                  {snap.phase === "DISCUSSION" ? (
                    <div className="liar-discussion-stage" role="status">
                      <p className="liar-discussion-banner-text">
                        이제 자유롭게 의견을 나누세요
                      </p>
                      <LiarSpeakTurnTimer
                        deadlineMs={snap.discussionDeadlineEpochMs}
                        label="토론 남은 시간"
                      />
                      <ul className="liar-speech-stage liar-speech-stage--discussion">
                        {snap.speeches.length === 0 ? (
                          <li className="liar-speech-empty">아직 발언이 없습니다.</li>
                        ) : (
                          (() => {
                            const s = snap.speeches[snap.speeches.length - 1]!;
                            return (
                              <li key={s.sequence} className="liar-speech-line">
                                <span className="liar-speech-name">{s.displayName}</span>
                                <span className="liar-speech-text">{s.text}</span>
                              </li>
                            );
                          })()
                        )}
                      </ul>
                    </div>
                  ) : (
                    <ul className="liar-speech-stage">
                      {snap.speeches.length === 0 ? (
                        <li className="liar-speech-empty">아직 발언이 없습니다.</li>
                      ) : (
                        (() => {
                          const s = snap.speeches[snap.speeches.length - 1]!;
                          return (
                            <li key={s.sequence} className="liar-speech-line">
                              <span className="liar-speech-name">{s.displayName}</span>
                              <span className="liar-speech-text">{s.text}</span>
                            </li>
                          );
                        })()
                      )}
                    </ul>
                  )}

                  {snap.phase === "SPEAKING" && snap.you.canSpeak && (
                    <div className="liar-inline liar-inline--stage">
                      <input
                        className="liar-input liar-input--grow"
                        value={speakDraft}
                        onChange={(e) => setSpeakDraft(e.target.value)}
                        placeholder="한 마디"
                        maxLength={500}
                      />
                      <button
                        type="button"
                        className="liar-primary"
                        onClick={() => void speak()}
                      >
                        말하기
                      </button>
                    </div>
                  )}

                  {snap.phase === "DECISION_VOTE" && (
                    <div className="liar-extension-vote">
                      <p className="liar-muted liar-extension-vote-lead">
                        더 발언을 이어갈지, 라이어 지명으로 끝낼지 선택하세요. (전원 투표 후
                        다수결)
                      </p>
                      <div className="liar-decision-tally">
                        <span>더 발언 {moreSpeakCount}표</span>
                        <span>·</span>
                        <span>지명·종료 {endGameCount}표</span>
                      </div>
                      {notDecisionVoted.length > 0 ? (
                        <p className="liar-muted liar-extension-pending">
                          미투표:{" "}
                          {notDecisionVoted.map((p) => p.displayName).join(" · ")}
                        </p>
                      ) : (
                        <p className="liar-lobby-pending-done">모두 투표했어요!</p>
                      )}
                      {!snap.spectator && (
                        <div className="liar-decision-actions">
                          <button
                            type="button"
                            className={[
                              "liar-decision-btn",
                              decisionVotesMap[playerId] === "MORE_SPEAK"
                                ? "liar-decision-btn--on"
                                : "",
                            ]
                              .filter(Boolean)
                              .join(" ")}
                            disabled={
                              extVoteBusy || decisionVotesMap[playerId] != null
                            }
                            onClick={() => void submitDecisionVote("MORE_SPEAK")}
                          >
                            더 발언하기
                          </button>
                          <button
                            type="button"
                            className={[
                              "liar-decision-btn",
                              decisionVotesMap[playerId] === "END_GAME"
                                ? "liar-decision-btn--on"
                                : "",
                            ]
                              .filter(Boolean)
                              .join(" ")}
                            disabled={
                              extVoteBusy || decisionVotesMap[playerId] != null
                            }
                            onClick={() => void submitDecisionVote("END_GAME")}
                          >
                            라이어 지명·게임 종료
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {snap.phase === "LIAR_VOTE" && (
                    <div className="liar-extension-vote">
                      <p className="liar-muted liar-extension-vote-lead">
                        라이어라고 생각하는 사람을 눌러 고른 뒤, 아래 투표 확정 버튼으로
                        제출하세요. 확정 전에는 언제든 다른 사람으로 바꿀 수 있어요. (본인
                        제외, 전원 투표 후 최다 득표자가 지명됩니다)
                      </p>
                      {notLiarVoted.length > 0 ? (
                        <p className="liar-muted liar-extension-pending">
                          미투표:{" "}
                          {notLiarVoted.map((p) => p.displayName).join(" · ")}
                        </p>
                      ) : (
                        <p className="liar-lobby-pending-done">모두 투표했어요!</p>
                      )}
                      <ul className="liar-liar-tally">
                        {snap.players.map((p) => (
                          <li key={p.playerId}>
                            {p.displayName}: {liarTally[p.playerId] ?? 0}표
                          </li>
                        ))}
                      </ul>
                      {!snap.spectator && (
                        <>
                          <div className="liar-liar-pick-grid">
                            {snap.players
                              .filter((p) => p.playerId !== playerId)
                              .map((p) => {
                                const submitted = liarVotesMap[playerId];
                                const isOn =
                                  submitted != null
                                    ? submitted === p.playerId
                                    : liarVotePick === p.playerId;
                                return (
                                  <button
                                    key={p.playerId}
                                    type="button"
                                    className={[
                                      "liar-liar-pick",
                                      isOn ? "liar-liar-pick--on" : "",
                                    ]
                                      .filter(Boolean)
                                      .join(" ")}
                                    disabled={extVoteBusy || submitted != null}
                                    onClick={() => setLiarVotePick(p.playerId)}
                                  >
                                    {p.displayName}
                                  </button>
                                );
                              })}
                          </div>
                          {liarVotesMap[playerId] == null ? (
                            <div className="liar-liar-confirm-row">
                              <button
                                type="button"
                                className="liar-primary liar-liar-confirm-btn"
                                disabled={
                                  extVoteBusy ||
                                  liarVotePick == null ||
                                  liarVotePick === ""
                                }
                                onClick={() => {
                                  if (liarVotePick == null || liarVotePick === "")
                                    return;
                                  void submitLiarVote(liarVotePick);
                                }}
                              >
                                투표 확정
                              </button>
                              {liarVotePick != null && liarVotePick !== "" ? (
                                <p className="liar-muted liar-liar-confirm-hint">
                                  지목:{" "}
                                  <strong>
                                    {displayNameById(snap.players, liarVotePick)}
                                  </strong>
                                </p>
                              ) : (
                                <p className="liar-muted liar-liar-confirm-hint">
                                  사람을 한 명 고른 뒤 확정해 주세요.
                                </p>
                              )}
                            </div>
                          ) : null}
                        </>
                      )}
                    </div>
                  )}

                  {!returnedToLobbyAfterGame &&
                    (snap.phase === "REVEAL" ||
                    (snap.phase === "LIAR_KEYWORD_GUESS" && liarMissVoteFlow) ||
                    (snap.phase === "ENDED" &&
                      liarMissVoteFlow &&
                      (snap.liarKeywordGuessWon === true ||
                        snap.liarKeywordGuessWon === false))) && (
                    <LiarRevealDrama
                      key={`${snap.nominatedPlayerId ?? ""}-${snap.trueLiarPlayerId ?? ""}`}
                      players={snap.players}
                      nominatedPlayerId={snap.nominatedPlayerId}
                      trueLiarPlayerId={snap.trueLiarPlayerId}
                      revealDeadlineMs={snap.revealDeadlineEpochMs}
                      revealPhase={snap.phase === "REVEAL"}
                      guessPhase={snap.phase === "LIAR_KEYWORD_GUESS"}
                      endedAfterKeywordGuess={
                        snap.phase === "ENDED" &&
                        liarMissVoteFlow &&
                        (snap.liarKeywordGuessWon === true ||
                          snap.liarKeywordGuessWon === false)
                      }
                      endedGuessWon={
                        snap.liarKeywordGuessWon === true
                          ? true
                          : snap.liarKeywordGuessWon === false
                            ? false
                            : null
                      }
                      endedKeyword={snap.you.keyword}
                      showCountdown={
                        snap.phase === "REVEAL" &&
                        snap.nominatedPlayerId != null &&
                        snap.trueLiarPlayerId != null &&
                        snap.nominatedPlayerId === snap.trueLiarPlayerId
                      }
                      spectator={snap.spectator}
                      youLiar={snap.you.liar}
                      keywordGuessDraft={keywordGuessDraft}
                      onKeywordGuessDraftChange={setKeywordGuessDraft}
                      keywordGuessBusy={keywordGuessBusy}
                      lobbyReturnBusy={lobbyReturnBusy}
                      onSubmitKeywordGuess={() => void submitKeywordGuess()}
                      onBackToLobby={() => void returnToRoomLobby()}
                      onLeaveToRoomList={() => void leaveToRoomList()}
                      onRevealMissAnimationComplete={handleRevealMissComplete}
                    />
                  )}

                  {!returnedToLobbyAfterGame &&
                    snap.phase === "ENDED" &&
                    !(
                      liarMissVoteFlow &&
                      (snap.liarKeywordGuessWon === true ||
                        snap.liarKeywordGuessWon === false)
                    ) && (
                    <LiarEndedScreen
                      players={snap.players}
                      nominatedPlayerId={snap.nominatedPlayerId}
                      trueLiarPlayerId={snap.trueLiarPlayerId}
                      liarKeywordGuessWon={snap.liarKeywordGuessWon}
                      keyword={snap.you.keyword}
                      spectator={snap.spectator}
                      lobbyReturnBusy={lobbyReturnBusy}
                      onBackToLobby={() => {
                        void returnToRoomLobby();
                      }}
                    />
                  )}
                </section>
              </LiarPlayerArena>
            </>
          )}

          {snap.phase === "DISCUSSION" && !snap.spectator && (
            <>
              <LiarChatFullModal
                open={chatFullOpen}
                onClose={() => setChatFullOpen(false)}
                rows={snap.chat}
              />
              <div className="liar-chat-fixed">
                <button
                  type="button"
                  className="liar-chat-preview"
                  onClick={() => setChatFullOpen(true)}
                  aria-label="전체 채팅 보기"
                >
                  <div className="liar-chat-preview-inner">
                    {snap.chat.length === 0 ? (
                      <span className="liar-muted">아직 메시지가 없습니다.</span>
                    ) : (
                      snap.chat.slice(-2).map((row, i) => (
                        <div
                          key={`pv-${row.atEpochMs}-${row.playerId}-${i}`}
                          className="liar-chat-preview-line"
                        >
                          <span className="liar-chat-preview-name">{row.displayName}</span>
                          <span>{row.text}</span>
                        </div>
                      ))
                    )}
                  </div>
                  <span className="liar-chat-preview-hint">탭하여 전체 보기</span>
                </button>
                <div className="liar-chat-fixed-inner">
                  <input
                    className="liar-input liar-input--grow"
                    value={chatDraft}
                    onChange={(e) => setChatDraft(e.target.value)}
                    placeholder="메시지"
                    maxLength={500}
                    onKeyDown={(e) => {
                      if (e.key !== "Enter" || e.shiftKey) return;
                      if (e.nativeEvent.isComposing) return;
                      e.preventDefault();
                      e.stopPropagation();
                      void chat();
                    }}
                  />
                  <button
                    type="button"
                    className="liar-primary liar-chat-send-btn"
                    onClick={() => void chat()}
                  >
                    보내기
                  </button>
                </div>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

export function LiarApp(): ReactNode {
  return (
    <Routes>
      <Route index element={<LiarIndex />} />
      <Route path="pick" element={<LiarPick />} />
      <Route path="home" element={<LiarHome />} />
      <Route path="room/:code" element={<LiarRoom />} />
      <Route path="*" element={<Navigate to="/liar" replace />} />
    </Routes>
  );
}
