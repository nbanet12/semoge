import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { Link, Route, Routes, useLocation } from "react-router-dom";
import { CatchMindApp } from "./catchmind/CatchMindApp";
import { LiarApp } from "./liar/LiarApp";
import "./App.css";
import {
  COLS,
  ROWS,
  jamoForWord,
  pickRandomAnswerWord,
} from "./game/constants";
import { jamoFromKeyEvent, keyboardRows } from "./game/keyboard";
import { mergeKeyStates } from "./game/keyboardHints";
import {
  issueNewPlayerId,
  loadPlayerId,
  loadStoredDisplayName,
  savePlayerProfile,
} from "./game/playerProfile";
import {
  fetchRankings,
  submitRelayProgress,
  type RankingEntry,
} from "./game/relayRankings";
import {
  loadRelaySession,
  saveRelaySession,
  type RelaySessionV1,
} from "./game/relaySessionStorage";
import { isAllowedGuessJamo } from "./game/validGuessKeys";
import { scoreGuess, type TileState } from "./game/wordleFeedback";

function tileStateToEmoji(s: TileState): string {
  if (s === "correct") return "🟩";
  if (s === "present") return "🟨";
  return "⬜";
}

function committedToEmojiLines(
  rows: { states: TileState[] }[],
): string[] {
  return rows.map((row) =>
    row.states.map(tileStateToEmoji).join(""),
  );
}

/** 릴레이 연속 성공 수에 따른 결과 복사용 한 줄 아이콘 */
function buildRelayStreakIconLine(streak: number): string {
  if (streak < 1) return "";
  if (streak > 100) return "🪐";
  if (streak > 50) return "😎".repeat(streak);
  if (streak > 10) return "🟥".repeat(streak);
  return "🟩".repeat(streak);
}

function buildLoseShareText(streak: number): string {
  const lines = [
    "세모게 꼬들 릴레이",
    streak > 0
      ? `연속 ${streak}개까지 성공`
      : "첫 문제에서 아쉽게 종료",
  ];
  const iconLine = buildRelayStreakIconLine(streak);
  if (iconLine) lines.push("", iconLine);
  return lines.join("\n");
}

export default function App() {
  const location = useLocation();
  const catchmindTab = location.pathname.startsWith("/catchmind");
  const liarTab = location.pathname.startsWith("/liar");

  const [{ session: initialSession }] = useState(() => ({
    session: loadRelaySession(),
  }));

  const [answerWord, setAnswerWord] = useState(
    () => initialSession?.answerWord ?? pickRandomAnswerWord(),
  );
  const [relayRound, setRelayRound] = useState(
    () => initialSession?.relayRound ?? 1,
  );
  const [rankings, setRankings] = useState<RankingEntry[]>([]);
  const [playerId, setPlayerId] = useState<string | null>(() => loadPlayerId());
  const [displayName, setDisplayName] = useState(() =>
    loadStoredDisplayName(),
  );
  /** 최초 진입 시 이름·id 없음 / 패배 후 다시시작 시 */
  const [profileModal, setProfileModal] = useState<"gate" | "restart" | null>(
    () => (loadPlayerId() ? null : "gate"),
  );
  const [profileNameDraft, setProfileNameDraft] = useState(() =>
    loadStoredDisplayName(),
  );

  const answerJamo = useMemo(
    () => [...jamoForWord(answerWord)],
    [answerWord],
  );

  const [committed, setCommitted] = useState<
    { guess: string[]; states: TileState[] }[]
  >(() => initialSession?.committed ?? []);
  const [draft, setDraft] = useState<string[]>(
    () => initialSession?.draft ?? [],
  );
  const [message, setMessage] = useState<string>(
    () => initialSession?.message ?? "",
  );
  const [ended, setEnded] = useState<"win" | "lose" | null>(
    () => initialSession?.ended ?? null,
  );
  const [inputPulseCol, setInputPulseCol] = useState<number | null>(null);
  const [commitRevealRow, setCommitRevealRow] = useState<number | null>(null);
  const [winModalOpen, setWinModalOpen] = useState(
    () => initialSession?.winModalOpen ?? false,
  );
  const [loseModalOpen, setLoseModalOpen] = useState(
    () => initialSession?.loseModalOpen ?? false,
  );
  const [rankModalOpen, setRankModalOpen] = useState(
    () => initialSession?.rankModalOpen ?? false,
  );
  const [copyToast, setCopyToast] = useState(false);
  const prevDraftLen = useRef(0);
  /** 패배 시 순위 1회만 반영 (복원 시 이미 처리된 패배면 true) */
  const lossRankRecorded = useRef(initialSession?.ended === "lose");

  const currentRow = committed.length;
  const canType =
    profileModal === null &&
    playerId !== null &&
    ended === null &&
    currentRow < ROWS;

  const draftInvalid = useMemo(
    () =>
      canType &&
      draft.length === COLS &&
      !isAllowedGuessJamo(draft),
    [canType, draft],
  );

  const rows = useMemo(() => {
    const out: {
      cells: {
        ch: string;
        state?: TileState;
        isCurrent: boolean;
        invalidDraft?: boolean;
      }[];
    }[] = [];
    for (let r = 0; r < ROWS; r++) {
      const cells: (typeof out)[number]["cells"] = [];
      if (r < committed.length) {
        const row = committed[r]!;
        for (let c = 0; c < COLS; c++) {
          cells.push({
            ch: row.guess[c] ?? "",
            state: row.states[c],
            isCurrent: false,
          });
        }
      } else if (r === currentRow && canType) {
        for (let c = 0; c < COLS; c++) {
          cells.push({
            ch: draft[c] ?? "",
            isCurrent: c === draft.length,
            invalidDraft: draftInvalid && Boolean(draft[c]),
          });
        }
      } else {
        for (let c = 0; c < COLS; c++) {
          cells.push({ ch: "", isCurrent: false });
        }
      }
      out.push({ cells });
    }
    return out;
  }, [committed, currentRow, draft, canType, draftInvalid]);

  useEffect(() => {
    let t: number | undefined;
    if (draft.length > prevDraftLen.current) {
      setInputPulseCol(draft.length - 1);
      t = window.setTimeout(() => setInputPulseCol(null), 220);
    }
    prevDraftLen.current = draft.length;
    return () => {
      if (t !== undefined) window.clearTimeout(t);
    };
  }, [draft]);

  useEffect(() => {
    if (commitRevealRow === null) return;
    const t = window.setTimeout(() => setCommitRevealRow(null), 800);
    return () => window.clearTimeout(t);
  }, [commitRevealRow]);

  useEffect(() => {
    if (ended !== "win") return;
    if (winModalOpen) return;
    const t = window.setTimeout(() => setWinModalOpen(true), 1000);
    return () => window.clearTimeout(t);
  }, [ended, winModalOpen]);

  useEffect(() => {
    if (ended !== "lose") {
      lossRankRecorded.current = false;
      return;
    }
    if (lossRankRecorded.current) return;
    lossRankRecorded.current = true;
    setLoseModalOpen(true);
  }, [ended]);

  useEffect(() => {
    void fetchRankings().then(setRankings);
  }, []);

  useEffect(() => {
    const session: RelaySessionV1 = {
      v: 1,
      answerWord,
      relayRound,
      committed,
      draft,
      message,
      ended,
      winModalOpen,
      loseModalOpen,
      rankModalOpen,
      rankRegisterOpen: false,
      rankRegisterStreak: 0,
      rankRegisterName: "",
    };
    saveRelaySession(session);
  }, [
    answerWord,
    relayRound,
    committed,
    draft,
    message,
    ended,
    winModalOpen,
    loseModalOpen,
    rankModalOpen,
  ]);

  const resetBoard = useCallback(() => {
    setCommitted([]);
    setDraft([]);
    setEnded(null);
    setMessage("");
    setCommitRevealRow(null);
    setWinModalOpen(false);
    setLoseModalOpen(false);
    setRankModalOpen(false);
    setInputPulseCol(null);
  }, []);

  const handleNextRelay = useCallback(() => {
    setRelayRound((r) => r + 1);
    setAnswerWord(pickRandomAnswerWord());
    resetBoard();
  }, [resetBoard]);

  const handleRestartRelay = useCallback(() => {
    lossRankRecorded.current = false;
    setRelayRound(1);
    setAnswerWord(pickRandomAnswerWord());
    resetBoard();
  }, [resetBoard]);

  const submit = useCallback(() => {
    if (!canType || draft.length !== COLS) return;
    if (!isAllowedGuessJamo(draft)) return;
    const guess = [...draft];
    const states = scoreGuess(answerJamo, guess);
    const rowIndex = committed.length;
    setCommitted((prev) => [...prev, { guess, states }]);
    setCommitRevealRow(rowIndex);
    setDraft([]);
    if (states.every((s) => s === "correct")) {
      setEnded("win");
      setMessage("정답!");
      if (playerId) {
        void submitRelayProgress(
          relayRound,
          displayName.trim(),
          playerId,
        ).then(setRankings);
      }
    } else if (committed.length + 1 >= ROWS) {
      setEnded("lose");
      setMessage(`기회 소진. 정답: ${answerWord}`);
    }
  }, [
    canType,
    draft,
    committed.length,
    answerJamo,
    answerWord,
    playerId,
    displayName,
    relayRound,
  ]);

  const backspace = useCallback(() => {
    if (!canType) return;
    setDraft((d) => d.slice(0, -1));
  }, [canType]);

  const addJamo = useCallback(
    (ch: string) => {
      if (!canType || ended) return;
      setDraft((d) => {
        if (d.length >= COLS) return d;
        return [...d, ch];
      });
      setMessage("");
    },
    [canType, ended],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (catchmindTab || liarTab) return;
      if (profileModal !== null) return;
      if (ended) return;
      if (e.isComposing) return;
      const el = e.target as HTMLElement | null;
      if (
        el &&
        (el.closest("input, textarea, select") ||
          el.isContentEditable)
      ) {
        return;
      }

      if (e.key === "Backspace") {
        e.preventDefault();
        backspace();
        return;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        submit();
        return;
      }

      const jamo = jamoFromKeyEvent(e);
      if (jamo) {
        e.preventDefault();
        addJamo(jamo);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [addJamo, backspace, submit, ended, profileModal, catchmindTab, liarTab]);

  const kbdRows = useMemo(() => keyboardRows(), []);

  const keyHints = useMemo(() => mergeKeyStates(committed), [committed]);

  const winEmojiLines = useMemo(
    () => committedToEmojiLines(committed),
    [committed],
  );

  const loseStreak = Math.max(0, relayRound - 1);

  const handleCopyLoseResult = useCallback(async () => {
    const text = buildLoseShareText(loseStreak);
    try {
      await navigator.clipboard.writeText(text);
      setCopyToast(true);
    } catch {
      /* ignore */
    }
  }, [loseStreak]);

  useEffect(() => {
    if (!copyToast) return;
    const t = window.setTimeout(() => setCopyToast(false), 2500);
    return () => window.clearTimeout(t);
  }, [copyToast]);

  const openRankModal = useCallback(() => {
    void fetchRankings().then(setRankings);
    setRankModalOpen(true);
  }, []);

  const applyNewPlayerProfile = useCallback((id: string, name: string) => {
    savePlayerProfile(id, name);
    setPlayerId(id);
    setDisplayName(name.trim().slice(0, 16));
    setProfileModal(null);
  }, []);

  const handleProfileGateConfirm = useCallback(() => {
    // iOS: 키보드 포커스가 있으면 첫 탭이 키보드만 닫히는 경우 완화
    (document.activeElement as HTMLElement | null)?.blur?.();
    const id = issueNewPlayerId();
    applyNewPlayerProfile(id, profileNameDraft);
  }, [applyNewPlayerProfile, profileNameDraft]);

  const handleProfileRestartConfirm = useCallback(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    const id = issueNewPlayerId();
    applyNewPlayerProfile(id, profileNameDraft);
    handleRestartRelay();
  }, [applyNewPlayerProfile, profileNameDraft, handleRestartRelay]);

  const openRestartProfileModal = useCallback(() => {
    setProfileNameDraft(loadStoredDisplayName());
    setProfileModal("restart");
  }, []);

  return (
    <div className={liarTab ? "app app--liar-wide" : "app"}>
      <div className="app-top-tabs" role="tablist" aria-label="게임 선택">
        <Link
          to="/"
          role="tab"
          aria-selected={!catchmindTab && !liarTab}
          className={
            !catchmindTab && !liarTab ? "app-tab app-tab--active" : "app-tab"
          }
        >
          꼬들 릴레이
        </Link>
        <Link
          to="/catchmind"
          role="tab"
          aria-selected={catchmindTab}
          className={
            catchmindTab ? "app-tab app-tab--active" : "app-tab"
          }
        >
          캐치마인드
        </Link>
        <Link
          to="/liar"
          role="tab"
          aria-selected={liarTab}
          className={
            liarTab ? "app-tab app-tab--active" : "app-tab"
          }
        >
          라이어 게임
        </Link>
      </div>

      <Routes>
        <Route path="/catchmind/*" element={<CatchMindApp />} />
        <Route path="/liar/*" element={<LiarApp />} />
        <Route
          path="/*"
          element={
        <>
      {copyToast && (
        <div className="toast toast--success" role="status">
          결과가 복사되었습니다.
        </div>
      )}
      {draftInvalid && (
        <div className="toast toast--invalid" role="status">
          이런, 목록에 없는 단어입니다.
        </div>
      )}

      <header className="app-header">
        <div className="header-left" aria-live="polite">
          <span className="header-relay">{relayRound}</span>
          <span className="header-run">Run!</span>
        </div>
        <h1 className="app-title">세모게 꼬들</h1>
        <div className="header-right">
          <button
            type="button"
            className="header-icon-btn"
            aria-label="순위 보기"
            title="순위 보기"
            onClick={openRankModal}
          >
            <svg
              className="header-icon-rank"
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden
            >
              <path d="M8 21h8M12 17v4M6 21h12" />
              <path d="M7 17h10V8a2 2 0 0 0-2-2H9a2 2 0 0 0-2 2v9z" />
              <path d="M7 8V6a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v2" />
              <path d="M9 12h.01M15 12h.01" />
            </svg>
          </button>
        </div>
      </header>

      <p className="sub">
        두 글자 단어 · 자모 6칸 (된소리는 같은 자모 2회)
      </p>
      {import.meta.env.DEV && (
        <p className="sub dev-answer" aria-label="개발용 정답 표시">
          <span className="dev-answer-label">[개발]</span> 정답:{" "}
          <strong>{answerWord}</strong>
        </p>
      )}

      <div className="grid" aria-label="추측 그리드">
        {rows.map((row, ri) => (
          <div key={ri} className="row">
            {row.cells.map((cell, ci) => {
              const st = cell.state;
              const isScored = st === "correct" || st === "present" || st === "absent";
              const cellKey =
                ri < committed.length
                  ? `c-${ri}-${committed[ri]!.guess.join("")}-${ci}`
                  : ri === currentRow && canType
                    ? `d-${ri}-${ci}`
                    : `e-${ri}-${ci}`;
              const inputPulse =
                ri === currentRow &&
                canType &&
                ci === inputPulseCol &&
                !isScored;
              const commitReveal =
                isScored && commitRevealRow !== null && ri === commitRevealRow;
              const invalidDraft = Boolean(cell.invalidDraft);
              return (
                <div
                  key={cellKey}
                  className={[
                    "tile",
                    cell.ch ? "filled" : "",
                    st ?? "",
                    isScored ? "scored" : "",
                    inputPulse ? "tile--input-pulse" : "",
                    commitReveal ? "tile--commit-reveal" : "",
                    invalidDraft ? "tile--invalid-draft" : "",
                    cell.isCurrent ? "current" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  style={
                    commitReveal
                      ? ({ "--commit-i": ci } as CSSProperties)
                      : undefined
                  }
                >
                  {cell.ch}
                </div>
              );
            })}
          </div>
        ))}
      </div>

      <div className="kbd" aria-label="자모 키보드">
        {kbdRows.slice(0, 2).map((line, ri) => (
          <div
            key={ri}
            className={ri === 1 ? "kbd-row kbd-row--fill" : "kbd-row"}
          >
            {line.map((ch, ci) => {
              const hint = keyHints.get(ch);
              return (
                <button
                  key={`${ri}-${ci}-${ch}`}
                  type="button"
                  className={[
                    "kbd-key",
                    hint ?? "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  disabled={!canType}
                  onClick={() => addJamo(ch)}
                >
                  {ch}
                </button>
              );
            })}
          </div>
        ))}
        <div className="kbd-row kbd-row--bottom">
          <button
            type="button"
            className="wide"
            disabled={!canType || draftInvalid}
            onClick={submit}
          >
            입력
          </button>
          {kbdRows[2]!.map((ch, ci) => {
            const hint = keyHints.get(ch);
            return (
              <button
                key={`2-${ci}-${ch}`}
                type="button"
                className={[
                  "kbd-key",
                  hint ?? "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                disabled={!canType}
                onClick={() => addJamo(ch)}
              >
                {ch}
              </button>
            );
          })}
          <button
            type="button"
            className="wide"
            disabled={!canType}
            onClick={backspace}
          >
            삭제
          </button>
        </div>
      </div>

      <p
        className={
          ended === "win" ? "status win" : ended === "lose" ? "status lose" : "status"
        }
      >
        {message}
      </p>

      {/* 승리: 다음문제만 */}
      {winModalOpen && ended === "win" && (
        <div className="modal-backdrop modal-backdrop--blocking" role="presentation">
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="win-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header modal-header--center">
              <h2 id="win-modal-title">정답!</h2>
            </div>
            <p className="modal-relay-line">
              {relayRound}번째 릴레이 문제를 맞혔어요.
            </p>
            <p className="modal-word">
              <strong>{answerWord}</strong>
            </p>
            <div className="modal-emoji-grid" aria-label="시도 결과">
              {winEmojiLines.map((line, i) => (
                <div key={i} className="modal-emoji-row">
                  {line}
                </div>
              ))}
            </div>
            <div className="modal-actions modal-actions--single">
              <button
                type="button"
                className="modal-btn modal-btn--next"
                onClick={handleNextRelay}
              >
                다음문제
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 패배: 결과복사 / 다시시작 */}
      {loseModalOpen && ended === "lose" && (
        <div className="modal-backdrop modal-backdrop--blocking" role="presentation">
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="lose-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header modal-header--center">
              <h2 id="lose-modal-title">릴레이 종료</h2>
            </div>
            <p className="modal-relay-line modal-relay-line--lose">
              {loseStreak > 0
                ? `연속 ${loseStreak}개까지 성공했어요.`
                : "아쉽게 첫 문제에서 끝났어요."}
            </p>
            <p className="modal-word">
              정답: <strong>{answerWord}</strong>
            </p>
            <div className="modal-emoji-grid" aria-label="시도 결과">
              {winEmojiLines.map((line, i) => (
                <div key={i} className="modal-emoji-row">
                  {line}
                </div>
              ))}
            </div>
            <div className="modal-actions">
              <button
                type="button"
                className="modal-btn modal-btn--copy"
                onClick={handleCopyLoseResult}
              >
                결과복사
              </button>
              <button
                type="button"
                className="modal-btn modal-btn--next"
                onClick={openRestartProfileModal}
              >
                다시시작
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 최초 진입: 이름·id / 패배 후 다시시작: 새 id + 닉 확인 */}
      {profileModal === "gate" && (
        <div
          className="modal-backdrop modal-backdrop--blocking modal-backdrop--top"
          role="presentation"
        >
          <div
            className="modal modal--rank-register"
            role="dialog"
            aria-modal="true"
            aria-labelledby="profile-gate-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header modal-header--center">
              <h2 id="profile-gate-title">시작하기</h2>
            </div>
            <p className="modal-relay-line modal-relay-line--register">
              랭킹에 쓰일 닉네임을 입력해 주세요. (비우면 익명)
            </p>
            <label className="rank-register-label" htmlFor="profile-gate-name">
              표시 이름
            </label>
            <input
              id="profile-gate-name"
              className="rank-register-input"
              type="text"
              maxLength={16}
              autoComplete="nickname"
              placeholder="닉네임"
              value={profileNameDraft}
              onChange={(e) => setProfileNameDraft(e.target.value)}
            />
            <div className="modal-actions modal-actions--register">
              <button
                type="button"
                className="modal-btn modal-btn--next modal-btn--full"
                onClick={handleProfileGateConfirm}
              >
                시작
              </button>
            </div>
          </div>
        </div>
      )}

      {profileModal === "restart" && (
        <div
          className="modal-backdrop modal-backdrop--blocking modal-backdrop--top"
          role="presentation"
        >
          <div
            className="modal modal--rank-register"
            role="dialog"
            aria-modal="true"
            aria-labelledby="profile-restart-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header modal-header--center">
              <h2 id="profile-restart-title">다시 시작</h2>
            </div>
            <p className="modal-relay-line modal-relay-line--register">
              새 런에 사용할 닉네임을 확인해 주세요.
            </p>
            <label
              className="rank-register-label"
              htmlFor="profile-restart-name"
            >
              표시 이름
            </label>
            <input
              id="profile-restart-name"
              className="rank-register-input"
              type="text"
              maxLength={16}
              autoComplete="nickname"
              placeholder="닉네임 (비우면 익명)"
              value={profileNameDraft}
              onChange={(e) => setProfileNameDraft(e.target.value)}
            />
            <div className="modal-actions modal-actions--register">
              <button
                type="button"
                className="modal-btn modal-btn--copy"
                onClick={() => setProfileModal(null)}
              >
                취소
              </button>
              <button
                type="button"
                className="modal-btn modal-btn--next"
                onClick={handleProfileRestartConfirm}
              >
                확인
              </button>
            </div>
          </div>
        </div>
      )}

      {rankModalOpen && (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={() => setRankModalOpen(false)}
        >
          <div
            className="modal modal--rank"
            role="dialog"
            aria-modal="true"
            aria-labelledby="rank-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h2 id="rank-modal-title">순위</h2>
              <button
                type="button"
                className="modal-close-x"
                aria-label="닫기"
                onClick={() => setRankModalOpen(false)}
              >
                ×
              </button>
            </div>
            <ol className="rank-list">
              {rankings.length === 0 ? (
                <li className="rank-empty">아직 기록이 없어요.</li>
              ) : (
                rankings.map((e, i) => (
                  <li
                    key={`${e.id ?? "legacy"}-${e.at}-${i}`}
                    className="rank-item"
                  >
                    <span className="rank-num">{i + 1}</span>
                    <span className="rank-name">
                      {e.name?.trim() ? e.name.trim() : "—"}
                    </span>
                    <span className="rank-streak">연속 {e.streak}개</span>
                    <span className="rank-date">
                      {new Date(e.at).toLocaleString("ko-KR", {
                        month: "numeric",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </li>
                ))
              )}
            </ol>
            <button
              type="button"
              className="modal-btn modal-btn--next modal-btn--full"
              onClick={() => setRankModalOpen(false)}
            >
              닫기
            </button>
          </div>
        </div>
      )}
        </>
          }
        />
      </Routes>
    </div>
  );
}
