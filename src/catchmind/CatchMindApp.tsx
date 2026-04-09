import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type ReactNode,
  type SetStateAction,
} from "react";
import {
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
} from "react-router-dom";
import { issueNewPlayerId } from "../game/playerProfile";
import { isSupabaseConfigured } from "../lib/supabaseClient";
import {
  canvasToImageBlob,
  DrawingCanvas,
  type DrawingHistoryApi,
} from "./DrawingCanvas";
import {
  createCatchmindGame,
  deleteCatchmindGame,
  getCatchmindGame,
  getDrawingPublicUrl,
  listCatchmindGames,
  listGuessesForGame,
  postCatchmindAuthorNote,
  removeDrawingFromStorage,
  setCatchmindReaction,
  submitCatchmindGuess,
  uploadDrawing,
} from "./catchmindApi";
import { ensureCatchmindVoterId } from "./catchmindVoterId";
import {
  getCatchmindPromptPool,
  pickRandomPrompt,
} from "./catchmindPromptPool";
import { CATCHMIND_NICKNAMES } from "./nicknames";
import type { CatchmindGameRow, CatchmindGuessRow } from "./types";
import "./catchmind.css";

const DISPLAY_NAME_KEY = "catchmind-display-name";

/** 정답 제출 행만 넘어옴 — 닉 중복 제거(먼저 맞춘 순) */
function uniqueSolverNames(rows: CatchmindGuessRow[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const x of rows) {
    const n = x.guesser_display_name.trim();
    if (!n || seen.has(n)) continue;
    seen.add(n);
    out.push(n);
  }
  return out;
}

function loadCatchmindDisplayName(): string {
  try {
    return localStorage.getItem(DISPLAY_NAME_KEY) ?? "";
  } catch {
    return "";
  }
}

function saveCatchmindDisplayName(name: string): void {
  try {
    localStorage.setItem(DISPLAY_NAME_KEY, name.trim());
  } catch {
    /* quota */
  }
}

function formatAuthorNoteTime(iso: string): string {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleString("ko-KR", {
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

type CatchMindContextValue = {
  displayName: string;
  toast: string | null;
  loading: boolean;
  lobbyGames: CatchmindGameRow[];
  playGame: CatchmindGameRow | null;
  guesses: CatchmindGuessRow[];
  guessDraft: string;
  setGuessDraft: (v: string) => void;
  createAnswerDraft: string;
  setCreateAnswerDraft: Dispatch<SetStateAction<string>>;
  showToast: (msg: string) => void;
  refreshLobby: () => Promise<void>;
  pickNickname: (name: string) => void;
  loadPlaySession: (gameId: string) => Promise<void>;
  sendGuess: () => Promise<void>;
  /** 플레이 중 게임 행만 갱신(붐업/붐따 등). 전체 로딩 스피너 없음 */
  refreshPlayGame: (gameId: string) => Promise<void>;
  publishDrawing: (
    answer: string,
    hint?: string,
    authorDeletePassword?: string,
  ) => Promise<void>;
  canvasRef: MutableRefObject<HTMLCanvasElement | null>;
  drawingHistoryRef: MutableRefObject<DrawingHistoryApi | null>;
};

const CatchMindContext = createContext<CatchMindContextValue | null>(null);

function useCatchMind(): CatchMindContextValue {
  const v = useContext(CatchMindContext);
  if (!v) throw new Error("useCatchMind outside provider");
  return v;
}

function CatchMindNotConfigured(): ReactNode {
  return (
    <div className="catchmind">
      <p className="catchmind-setup">
        Supabase 환경변수{" "}
        <code className="catchmind-code">VITE_SUPABASE_URL</code>,{" "}
        <code className="catchmind-code">VITE_SUPABASE_ANON_KEY</code> 를
        설정한 뒤 다시 빌드해 주세요.
      </p>
      <p className="catchmind-setup-hint">
        DB·Storage·RPC는{" "}
        <code className="catchmind-code">supabase/catchmind-schema.sql</code>
        을 Supabase SQL 편집기에서 실행하면 됩니다.
      </p>
    </div>
  );
}

function CatchMindShell(): ReactNode {
  const navigate = useNavigate();
  const location = useLocation();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingHistoryRef = useRef<DrawingHistoryApi | null>(null);
  const [displayName, setDisplayName] = useState(() =>
    loadCatchmindDisplayName(),
  );
  const [toast, setToast] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [lobbyGames, setLobbyGames] = useState<CatchmindGameRow[]>([]);
  const [playGame, setPlayGame] = useState<CatchmindGameRow | null>(null);
  const [guesses, setGuesses] = useState<CatchmindGuessRow[]>([]);
  const [guessDraft, setGuessDraft] = useState("");
  const [createAnswerDraft, setCreateAnswerDraft] = useState("");

  const configured = isSupabaseConfigured();

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2800);
  }, []);

  const refreshLobby = useCallback(async () => {
    if (!configured) return;
    setLoading(true);
    try {
      const list = await listCatchmindGames(displayName.trim());
      setLobbyGames(list);
    } catch (e) {
      showToast(
        e instanceof Error ? e.message : "목록을 불러오지 못했습니다.",
      );
    } finally {
      setLoading(false);
    }
  }, [configured, displayName, showToast]);

  useEffect(() => {
    if (!configured) return;
    if (location.pathname === "/catchmind/lobby") void refreshLobby();
  }, [configured, location.pathname, refreshLobby]);

  const pickNickname = useCallback(
    (name: string) => {
      const n = name.trim();
      if (!n) return;
      saveCatchmindDisplayName(n);
      setDisplayName(n);
      navigate("/catchmind/lobby", { replace: true });
    },
    [navigate],
  );

  const refreshPlayGame = useCallback(
    async (gameId: string) => {
      if (!configured) return;
      try {
        const g = await getCatchmindGame(gameId, ensureCatchmindVoterId());
        if (g) {
          setPlayGame((prev) => (prev?.id === gameId ? g : prev));
        }
      } catch (e) {
        showToast(
          e instanceof Error
            ? e.message
            : "정보를 새로고침하지 못했습니다.",
        );
      }
    },
    [configured, showToast],
  );

  const loadPlaySession = useCallback(
    async (gameId: string) => {
      if (!configured) return;
      setPlayGame(null);
      setLoading(true);
      try {
        const g = await getCatchmindGame(gameId, ensureCatchmindVoterId());
        if (!g) {
          showToast("게임을 찾을 수 없습니다.");
          navigate("/catchmind/lobby", { replace: true });
          return;
        }
        setPlayGame(g);
        const gs = await listGuessesForGame(gameId);
        setGuesses(gs);
        setGuessDraft("");
      } catch (e) {
        showToast(
          e instanceof Error
            ? e.message
            : "게임 정보를 불러오지 못했습니다.",
        );
      } finally {
        setLoading(false);
      }
    },
    [configured, showToast, navigate],
  );

  const sendGuess = useCallback(async () => {
    if (!configured || !playGame) return;
    const text = guessDraft.trim();
    if (!text) {
      showToast("정답을 입력해 주세요.");
      return;
    }
    const name = displayName.trim();
    if (!name) {
      showToast("닉네임을 먼저 선택해 주세요.");
      navigate("/catchmind/pick");
      return;
    }
    setLoading(true);
    try {
      const res = await submitCatchmindGuess({
        gameId: playGame.id,
        guesserDisplayName: name,
        guessText: text,
      });
      if (!res.ok) {
        showToast(res.error);
        return;
      }
      if (res.correct) {
        showToast("정답이에요! 정답은 다른 분에게 공개되지 않아요.");
        const g = await getCatchmindGame(
          playGame.id,
          ensureCatchmindVoterId(),
        );
        if (g) setPlayGame(g);
        const gs = await listGuessesForGame(playGame.id);
        setGuesses(gs);
        setGuessDraft("");
      } else {
        showToast("아쉽네요, 다시 시도해 보세요.");
        setGuessDraft("");
      }
    } catch (e) {
      showToast(
        e instanceof Error ? e.message : "전송에 실패했습니다.",
      );
    } finally {
      setLoading(false);
    }
  }, [
    configured,
    playGame,
    guessDraft,
    displayName,
    showToast,
    navigate,
  ]);

  const publishDrawing = useCallback(
    async (answer: string, hint?: string, authorDeletePassword?: string) => {
      if (!configured) return;
      const trimmed = answer.trim();
      if (!trimmed) {
        showToast("제시어가 비었습니다.");
        return;
      }
      const author = displayName.trim();
      if (!author) {
        showToast("닉네임을 먼저 선택해 주세요.");
        navigate("/catchmind/pick");
        return;
      }
      const canvas = canvasRef.current;
      if (!canvas) return;
      setLoading(true);
      try {
        const blob = await canvasToImageBlob(canvas);
        const gameId = issueNewPlayerId();
        const path = await uploadDrawing(gameId, blob);
        const hintTrim = hint?.trim();
        const delTrim = authorDeletePassword?.trim();
        await createCatchmindGame({
          id: gameId,
          authorDisplayName: author,
          answerText: trimmed,
          drawingStoragePath: path,
          ...(hintTrim ? { hintText: hintTrim } : {}),
          ...(delTrim ? { authorDeletePassword: delTrim } : {}),
        });
        showToast("퀴즈가 올라갔어요!");
        navigate("/catchmind/lobby", { replace: true });
        void refreshLobby();
      } catch (e) {
        showToast(
          e instanceof Error ? e.message : "저장에 실패했습니다.",
        );
      } finally {
        setLoading(false);
      }
    },
    [configured, displayName, showToast, navigate, refreshLobby],
  );

  const value: CatchMindContextValue = {
    displayName,
    toast,
    loading,
    lobbyGames,
    playGame,
    guesses,
    guessDraft,
    setGuessDraft,
    createAnswerDraft,
    setCreateAnswerDraft,
    showToast,
    refreshLobby,
    pickNickname,
    loadPlaySession,
    sendGuess,
    refreshPlayGame,
    publishDrawing,
    canvasRef,
    drawingHistoryRef,
  };

  return (
    <CatchMindContext.Provider value={value}>
      <Outlet />
    </CatchMindContext.Provider>
  );
}

function CatchMindLayout(): ReactNode {
  if (!isSupabaseConfigured()) {
    return <CatchMindNotConfigured />;
  }
  return <CatchMindShell />;
}

function CatchMindIndex(): ReactNode {
  const saved = loadCatchmindDisplayName().trim();
  return <Navigate to={saved ? "lobby" : "pick"} replace />;
}

function CatchMindPick(): ReactNode {
  const { toast, pickNickname } = useCatchMind();
  return (
    <div className="catchmind">
      {toast && (
        <div className="catchmind-toast" role="status">
          {toast}
        </div>
      )}
      <h2 className="catchmind-title">캐치마인드</h2>
      <p className="catchmind-lead">누구로 들어갈지 선택해 주세요.</p>
      <ul className="catchmind-nick-grid">
        {CATCHMIND_NICKNAMES.map((n) => (
          <li key={n}>
            <button
              type="button"
              className="catchmind-nick-btn"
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

function CatchMindLobby(): ReactNode {
  const navigate = useNavigate();
  const {
    displayName,
    toast,
    loading,
    lobbyGames,
    refreshLobby,
  } = useCatchMind();

  if (!displayName.trim()) {
    return <Navigate to="/catchmind/pick" replace />;
  }

  return (
    <div className="catchmind catchmind--lobby">
      {toast && (
        <div className="catchmind-toast" role="status">
          {toast}
        </div>
      )}
      <header className="catchmind-bar">
        <span className="catchmind-me">
          {displayName.trim() || "—"}
        </span>
        <button
          type="button"
          className="catchmind-link"
          onClick={() => navigate("/catchmind/pick")}
        >
          닉 변경
        </button>
      </header>
      <h2 className="catchmind-title">퀴즈 목록</h2>
      <div className="catchmind-actions">
        <button
          type="button"
          className="catchmind-primary"
          disabled={loading}
          onClick={() => navigate("/catchmind/new")}
        >
          게임 만들기
        </button>
        <button
          type="button"
          className="catchmind-secondary"
          disabled={loading}
          onClick={() => void refreshLobby()}
        >
          새로고침
        </button>
      </div>
      <ul className="catchmind-game-grid">
        {lobbyGames.length === 0 && !loading && (
          <li className="catchmind-empty catchmind-empty--grid">
            아직 퀴즈가 없어요.
          </li>
        )}
        {lobbyGames.map((g) => {
          const thumbUrl = getDrawingPublicUrl(g.drawing_storage_path);
          const dateStr = new Date(g.created_at).toLocaleString("ko-KR", {
            month: "numeric",
            day: "numeric",
            hour: "2-digit",
            minute: "2-digit",
          });
          const nSolvers = g.correct_solver_count ?? 0;
          const viewerSolved = g.viewer_has_solved === true;
          const othersActive =
            nSolvers > 0 || g.status === "solved";
          const tagClass = viewerSolved
            ? "catchmind-tag catchmind-tag--done catchmind-tag--float"
            : othersActive
              ? "catchmind-tag catchmind-tag--warm catchmind-tag--float"
              : "catchmind-tag catchmind-tag--open catchmind-tag--float";
          const tagLabel = viewerSolved
            ? "완료"
            : othersActive
              ? "도전 중"
              : "진행중";
          const desc = viewerSolved
            ? nSolvers > 1
              ? `이미 맞혔어요. 지금은 ${nSolvers}명이 정답을 맞힌 상태예요.`
              : "이미 맞혔어요. 그림을 다시 보려면 눌러 주세요."
            : nSolvers > 0
              ? `${nSolvers}명이 맞혔어요. 아직인 분은 계속 도전해 보세요.`
              : `${g.author_display_name}님의 문제 — 도전해 보세요.`;
          return (
            <li key={g.id}>
              <button
                type="button"
                className="catchmind-game-card"
                onClick={() => navigate(`/catchmind/play/${g.id}`)}
              >
                <div className="catchmind-game-card-thumb-wrap">
                  <img
                    src={thumbUrl}
                    alt=""
                    className="catchmind-game-card-thumb"
                    loading="lazy"
                    decoding="async"
                  />
                  <span className={tagClass}>
                    {tagLabel}
                  </span>
                </div>
                <div className="catchmind-game-card-body">
                  <div className="catchmind-game-card-title">
                    <span className="catchmind-game-card-author">
                      {g.author_display_name}
                    </span>
                    <span className="catchmind-game-card-dot" aria-hidden>
                      ·
                    </span>
                    <time
                      className="catchmind-game-card-time"
                      dateTime={g.created_at}
                    >
                      {dateStr}
                    </time>
                    {g.has_hint ? (
                      <span className="catchmind-hint-pill">힌트</span>
                    ) : null}
                  </div>
                  <p className="catchmind-game-card-desc">{desc}</p>
                  <p className="catchmind-game-card-boom" aria-label="붐업·붐따 수">
                    붐업 {g.boom_up_count ?? 0}
                    <span className="catchmind-game-card-boom-sep" aria-hidden>
                      ·
                    </span>
                    붐따 {g.boom_dda_count ?? 0}
                  </p>
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function CatchMindPlay(): ReactNode {
  const navigate = useNavigate();
  const { gameId } = useParams<{ gameId: string }>();
  const {
    toast,
    loading,
    playGame,
    guesses,
    guessDraft,
    setGuessDraft,
    loadPlaySession,
    sendGuess,
    displayName,
    showToast,
    refreshLobby,
    refreshPlayGame,
  } = useCatchMind();
  const [hintRevealed, setHintRevealed] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassModal, setDeletePassModal] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [reactionBusy, setReactionBusy] = useState(false);
  const [authorCommentDraft, setAuthorCommentDraft] = useState("");
  const [authorHintDraft, setAuthorHintDraft] = useState("");
  const [authorPostPassword, setAuthorPostPassword] = useState("");
  const [authorPostBusy, setAuthorPostBusy] = useState(false);
  const [revealedExtraHints, setRevealedExtraHints] = useState<
    Record<string, boolean>
  >({});

  useEffect(() => {
    if (!gameId) return;
    void loadPlaySession(gameId);
  }, [gameId, loadPlaySession]);

  useEffect(() => {
    setHintRevealed(false);
    setRevealedExtraHints({});
  }, [gameId]);

  if (!gameId) {
    return <Navigate to="/catchmind/lobby" replace />;
  }

  if (!playGame || playGame.id !== gameId) {
    return (
      <div className="catchmind">
        {toast && (
          <div className="catchmind-toast" role="status">
            {toast}
          </div>
        )}
        <p className="catchmind-lead">불러오는 중…</p>
      </div>
    );
  }

  const imageUrl = getDrawingPublicUrl(playGame.drawing_storage_path);
  const solverNames = uniqueSolverNames(guesses);
  const hintPlain = (playGame.hint_text ?? "").trim();
  const hasHint = hintPlain.length > 0;
  const answerLen =
    typeof playGame.answer_length === "number" && playGame.answer_length > 0
      ? playGame.answer_length
      : null;
  const me = displayName.trim();
  const iSolved = me
    ? guesses.some((g) => g.guesser_display_name.trim() === me)
    : false;
  const isAuthor =
    me.length > 0 &&
    playGame.author_display_name.trim() === me;
  const needsPassToDelete = Boolean(playGame.requires_delete_password);
  const authorNotes = playGame.author_notes ?? [];
  const commentNotes = authorNotes.filter((n) => n.kind === "comment");
  const extraHintNotes = authorNotes.filter((n) => n.kind === "hint");

  const runDeleteGame = async (password: string) => {
    if (!me) {
      showToast("닉네임을 먼저 선택해 주세요.");
      return;
    }
    setDeleting(true);
    try {
      const path = playGame.drawing_storage_path;
      const res = await deleteCatchmindGame({
        gameId: playGame.id,
        authorDisplayName: me,
        password,
      });
      if (!res.ok) {
        if (res.error === "bad_password") {
          showToast("비밀번호가 맞지 않아요.");
        } else if (res.error === "forbidden") {
          showToast("출제자만 삭제할 수 있어요.");
        } else if (res.error === "not_found") {
          showToast("이미 삭제되었거나 없는 문제예요.");
        } else {
          showToast("삭제에 실패했습니다.");
        }
        return;
      }
      try {
        await removeDrawingFromStorage(path);
      } catch {
        /* 스토리지 정리 실패는 무시 */
      }
      setDeleteOpen(false);
      setDeletePassModal("");
      showToast("문제를 삭제했어요.");
      navigate("/catchmind/lobby");
      void refreshLobby();
    } catch (e) {
      showToast(
        e instanceof Error ? e.message : "삭제에 실패했습니다.",
      );
    } finally {
      setDeleting(false);
    }
  };

  const tapBoom = async (kind: "up" | "down") => {
    const cur = playGame.viewer_reaction ?? null;
    const rpcVote: "up" | "down" | "none" =
      kind === "up"
        ? cur === "up"
          ? "none"
          : "up"
        : cur === "down"
          ? "none"
          : "down";
    setReactionBusy(true);
    try {
      const res = await setCatchmindReaction({
        gameId: playGame.id,
        voterId: ensureCatchmindVoterId(),
        vote: rpcVote,
      });
      if (!res.ok) {
        const map: Record<string, string> = {
          invalid_voter: "다시 시도해 주세요.",
          not_found: "문제를 찾을 수 없어요.",
          invalid_vote: "요청을 처리하지 못했습니다.",
        };
        showToast(map[res.error] ?? "붐업/붐따를 저장하지 못했습니다.");
        return;
      }
      await refreshPlayGame(playGame.id);
    } catch (e) {
      showToast(
        e instanceof Error ? e.message : "붐업/붐따에 실패했습니다.",
      );
    } finally {
      setReactionBusy(false);
    }
  };

  const onTapDeleteProblem = () => {
    if (needsPassToDelete) {
      setDeletePassModal("");
      setDeleteOpen(true);
      return;
    }
    if (
      typeof window !== "undefined" &&
      !window.confirm("이 문제를 삭제할까요? 복구할 수 없어요.")
    ) {
      return;
    }
    void runDeleteGame("");
  };

  const submitAuthorPost = async (kind: "comment" | "hint") => {
    const body =
      kind === "comment"
        ? authorCommentDraft.trim()
        : authorHintDraft.trim();
    if (!body) {
      showToast(
        kind === "comment"
          ? "댓글 내용을 입력해 주세요."
          : "힌트 내용을 입력해 주세요.",
      );
      return;
    }
    if (!me) {
      showToast("닉네임을 먼저 선택해 주세요.");
      return;
    }
    setAuthorPostBusy(true);
    try {
      const res = await postCatchmindAuthorNote({
        gameId: playGame.id,
        authorDisplayName: me,
        password: needsPassToDelete ? authorPostPassword : "",
        kind,
        body,
      });
      if (!res.ok) {
        const map: Record<string, string> = {
          bad_password: "비밀번호가 맞지 않아요.",
          forbidden: "출제자만 올릴 수 있어요.",
          not_found: "문제를 찾을 수 없어요.",
          invalid_body: "내용은 1~1000자로 입력해 주세요.",
          invalid_kind: "요청이 올바르지 않아요.",
        };
        showToast(map[res.error] ?? "저장에 실패했습니다.");
        return;
      }
      if (kind === "comment") setAuthorCommentDraft("");
      else setAuthorHintDraft("");
      showToast(
        kind === "comment" ? "댓글을 올렸어요." : "추가 힌트를 올렸어요.",
      );
      await refreshPlayGame(playGame.id);
      void refreshLobby();
    } catch (e) {
      showToast(
        e instanceof Error ? e.message : "저장에 실패했습니다.",
      );
    } finally {
      setAuthorPostBusy(false);
    }
  };

  return (
    <div className="catchmind">
      {toast && (
        <div className="catchmind-toast" role="status">
          {toast}
        </div>
      )}
      {deleteOpen && (
        <div
          className="catchmind-modal-backdrop"
          role="presentation"
          onClick={() => !deleting && setDeleteOpen(false)}
        >
          <div
            className="catchmind-modal"
            role="dialog"
            aria-labelledby="catchmind-delete-title"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 id="catchmind-delete-title" className="catchmind-modal-title">
              문제 삭제
            </h3>
            <p className="catchmind-modal-lead">
              출제 시 설정한 비밀번호를 입력해 주세요.
            </p>
            <input
              className="catchmind-input catchmind-input--block"
              type="password"
              autoComplete="current-password"
              placeholder="삭제용 비밀번호"
              value={deletePassModal}
              onChange={(e) => setDeletePassModal(e.target.value)}
              disabled={deleting}
            />
            <div className="catchmind-modal-actions">
              <button
                type="button"
                className="catchmind-secondary"
                disabled={deleting}
                onClick={() => setDeleteOpen(false)}
              >
                취소
              </button>
              <button
                type="button"
                className="catchmind-primary"
                disabled={deleting}
                onClick={() => void runDeleteGame(deletePassModal)}
              >
                삭제
              </button>
            </div>
          </div>
        </div>
      )}
      <button
        type="button"
        className="catchmind-back"
        onClick={() => navigate(-1)}
      >
        ← 목록
      </button>
      {iSolved ? (
        <p className="catchmind-solved-self" role="status">
          정답을 맞혔어요
        </p>
      ) : null}
      {isAuthor ? (
        <div className="catchmind-author-actions">
          <button
            type="button"
            className="catchmind-secondary catchmind-secondary--danger"
            disabled={loading || deleting}
            onClick={() => void onTapDeleteProblem()}
          >
            이 문제 삭제
          </button>
        </div>
      ) : null}
        <div className="catchmind-draw-wrap">
          <img
            src={imageUrl}
            alt="출제 그림"
            className="catchmind-draw-img"
          />
        </div>
        <div
          className="catchmind-boom-row"
          role="group"
          aria-label="붐업·붐따"
        >
          <button
            type="button"
            className={
              playGame.viewer_reaction === "up"
                ? "catchmind-boom-btn catchmind-boom-btn--up catchmind-boom-btn--active"
                : "catchmind-boom-btn catchmind-boom-btn--up"
            }
            aria-pressed={playGame.viewer_reaction === "up"}
            disabled={loading || reactionBusy}
            onClick={() => void tapBoom("up")}
          >
            <span className="catchmind-boom-icon" aria-hidden>
              👍
            </span>
            <span className="catchmind-boom-label">붐업</span>
            <span className="catchmind-boom-count">
              {playGame.boom_up_count ?? 0}
            </span>
          </button>
          <button
            type="button"
            className={
              playGame.viewer_reaction === "down"
                ? "catchmind-boom-btn catchmind-boom-btn--down catchmind-boom-btn--active"
                : "catchmind-boom-btn catchmind-boom-btn--down"
            }
            aria-pressed={playGame.viewer_reaction === "down"}
            disabled={loading || reactionBusy}
            onClick={() => void tapBoom("down")}
          >
            <span
              className="catchmind-boom-icon catchmind-boom-icon--flip"
              aria-hidden
            >
              👍
            </span>
            <span className="catchmind-boom-label">붐따</span>
            <span className="catchmind-boom-count">
              {playGame.boom_dda_count ?? 0}
            </span>
          </button>
        </div>
        {isAuthor ? (
          <div className="catchmind-author-post">
            <p className="catchmind-label">출제자 메모</p>
            <p className="catchmind-author-post-lead">
              다른 참가자에게 보이는 댓글과, 처음 힌트 외에 추가 힌트를 남길
              수 있어요.
            </p>
            {needsPassToDelete ? (
              <input
                className="catchmind-input catchmind-input--block catchmind-author-post-pass"
                type="password"
                autoComplete="off"
                placeholder="출제 시 설정한 비밀번호"
                value={authorPostPassword}
                onChange={(e) => setAuthorPostPassword(e.target.value)}
                disabled={authorPostBusy}
              />
            ) : null}
            <label
              className="catchmind-label catchmind-label--inline"
              htmlFor="catchmind-author-comment"
            >
              댓글
            </label>
            <textarea
              id="catchmind-author-comment"
              className="catchmind-textarea"
              rows={2}
              maxLength={1000}
              placeholder="참가자에게 남기는 말"
              value={authorCommentDraft}
              onChange={(e) => setAuthorCommentDraft(e.target.value)}
              disabled={authorPostBusy}
            />
            <button
              type="button"
              className="catchmind-secondary catchmind-author-post-btn"
              disabled={loading || authorPostBusy}
              onClick={() => void submitAuthorPost("comment")}
            >
              댓글 올리기
            </button>
            <label
              className="catchmind-label catchmind-label--inline"
              htmlFor="catchmind-author-hint"
            >
              추가 힌트
            </label>
            <textarea
              id="catchmind-author-hint"
              className="catchmind-textarea"
              rows={2}
              maxLength={1000}
              placeholder="나중에 덧붙이는 힌트"
              value={authorHintDraft}
              onChange={(e) => setAuthorHintDraft(e.target.value)}
              disabled={authorPostBusy}
            />
            <button
              type="button"
              className="catchmind-secondary catchmind-author-post-btn"
              disabled={loading || authorPostBusy}
              onClick={() => void submitAuthorPost("hint")}
            >
              힌트 추가
            </button>
          </div>
        ) : null}
        {commentNotes.length > 0 ? (
          <div className="catchmind-author-comments-block">
            <p className="catchmind-label">출제자 댓글</p>
            <ul className="catchmind-author-comment-list">
              {commentNotes.map((n) => (
                <li key={n.id} className="catchmind-author-comment-item">
                  <time
                    className="catchmind-author-comment-time"
                    dateTime={n.created_at}
                  >
                    {formatAuthorNoteTime(n.created_at)}
                  </time>
                  <p className="catchmind-author-comment-body">{n.body}</p>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {hasHint ? (
          <div className="catchmind-hint-block">
            <p className="catchmind-label">힌트</p>
            {!hintRevealed ? (
              <button
                type="button"
                className="catchmind-hint-mosaic"
                aria-expanded={false}
                onClick={() => setHintRevealed(true)}
              >
                <span className="catchmind-hint-mosaic-visual" aria-hidden />
                <span className="catchmind-hint-mosaic-label">
                  탭해서 힌트 보기
                </span>
              </button>
            ) : (
              <p
                className="catchmind-hint-revealed"
                aria-live="polite"
              >
                {hintPlain}
              </p>
            )}
          </div>
        ) : null}
        {extraHintNotes.length > 0 ? (
          <div className="catchmind-extra-hints-block">
            <p className="catchmind-label">추가 힌트</p>
            <ul className="catchmind-extra-hint-list">
              {extraHintNotes.map((n, idx) => (
                <li key={n.id} className="catchmind-extra-hint-item">
                  <p className="catchmind-extra-hint-badge">
                    추가 {idx + 1}
                    {n.created_at ? (
                      <time
                        className="catchmind-extra-hint-time"
                        dateTime={n.created_at}
                      >
                        {formatAuthorNoteTime(n.created_at)}
                      </time>
                    ) : null}
                  </p>
                  {!revealedExtraHints[n.id] ? (
                    <button
                      type="button"
                      className="catchmind-hint-mosaic"
                      aria-expanded={false}
                      onClick={() =>
                        setRevealedExtraHints((prev) => ({
                          ...prev,
                          [n.id]: true,
                        }))
                      }
                    >
                      <span
                        className="catchmind-hint-mosaic-visual"
                        aria-hidden
                      />
                      <span className="catchmind-hint-mosaic-label">
                        탭해서 힌트 보기
                      </span>
                    </button>
                  ) : (
                    <p
                      className="catchmind-hint-revealed"
                      aria-live="polite"
                    >
                      {n.body}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <div className="catchmind-guess">
          <label className="catchmind-label" htmlFor="guess-input">
            정답 맞히기
          </label>
          {answerLen !== null && (
            <p className="catchmind-answer-length" aria-live="polite">
              정답은 <strong>{answerLen}</strong>글자예요.
            </p>
          )}
          <input
            id="guess-input"
            className="catchmind-input"
            type="text"
            autoComplete="off"
            placeholder={
              answerLen !== null
                ? `제시어를 입력 (${answerLen}글자)`
                : "제시어를 입력"
            }
            value={guessDraft}
            onChange={(e) => setGuessDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                void sendGuess();
              }
            }}
          />
          <button
            type="button"
            className="catchmind-primary"
            disabled={loading}
            onClick={() => void sendGuess()}
          >
            제출
          </button>
        </div>
        {solverNames.length > 0 && (
          <div className="catchmind-solver-list">
            <h3 className="catchmind-subtitle">정답을 맞힌 사람</h3>
            <p className="catchmind-solver-list-hint">
              정답 단어는 공개되지 않아요. 아직인 분은 계속 풀어 주세요.
            </p>
            <ul className="catchmind-solver-names">
              {solverNames.map((name) => (
                <li key={name}>
                  {name}
                  {me && name === me ? (
                    <span className="catchmind-solver-you">맞혔어요</span>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        )}
    </div>
  );
}

function CatchMindCreatePrompt(): ReactNode {
  const navigate = useNavigate();
  const { toast, createAnswerDraft, setCreateAnswerDraft, showToast } =
    useCatchMind();
  const [hintDraft, setHintDraft] = useState("");
  const [deletePassDraft, setDeletePassDraft] = useState("");
  const [promptPoolLoading, setPromptPoolLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setPromptPoolLoading(true);
    void getCatchmindPromptPool().then((pool) => {
      if (cancelled) return;
      setPromptPoolLoading(false);
      const p = pickRandomPrompt(pool);
      setCreateAnswerDraft((prev) => (prev.trim() === "" && p ? p : prev));
    });
    return () => {
      cancelled = true;
    };
  }, [setCreateAnswerDraft]);

  const shuffleSuggestedPrompt = useCallback(() => {
    void getCatchmindPromptPool().then((pool) => {
      const next = pickRandomPrompt(pool, createAnswerDraft);
      if (next) setCreateAnswerDraft(next);
      else showToast("제시어 목록을 불러오지 못했습니다.");
    });
  }, [createAnswerDraft, setCreateAnswerDraft, showToast]);

  return (
    <div className="catchmind">
      {toast && (
        <div className="catchmind-toast" role="status">
          {toast}
        </div>
      )}
      <button
        type="button"
        className="catchmind-back"
        onClick={() => navigate(-1)}
      >
        ← 취소
      </button>
      <h2 className="catchmind-title">제시어</h2>
      <p className="catchmind-lead">
        다른 사람이 맞출 단어·구를 정해 주세요.
      </p>
      <div className="catchmind-suggest-row">
        <input
          id="answer-draft"
          className="catchmind-input catchmind-suggest-input"
          type="text"
          maxLength={80}
          placeholder={
            promptPoolLoading ? "제시어 불러오는 중…" : "예: 초코파이"
          }
          value={createAnswerDraft}
          onChange={(e) => setCreateAnswerDraft(e.target.value)}
          disabled={promptPoolLoading}
        />
        <button
          type="button"
          className="catchmind-suggest-shuffle"
          title="다른 제시어"
          aria-label="다른 제시어 추천"
          disabled={promptPoolLoading}
          onClick={() => shuffleSuggestedPrompt()}
        >
          <span className="catchmind-suggest-shuffle-icon" aria-hidden>
            ↻
          </span>
          <span className="catchmind-suggest-shuffle-label">다음</span>
        </button>
      </div>
      <label className="catchmind-label catchmind-label--spaced" htmlFor="hint-draft">
        힌트 (선택)
      </label>
      <input
        id="hint-draft"
        className="catchmind-input catchmind-input--block"
        type="text"
        maxLength={120}
        placeholder="어려울 때를 위한 짧은 힌트 — 비워도 됩니다"
        value={hintDraft}
        onChange={(e) => setHintDraft(e.target.value)}
      />
      <label
        className="catchmind-label catchmind-label--spaced"
        htmlFor="delete-pass-draft"
      >
        삭제용 비밀번호 (선택)
      </label>
      <input
        id="delete-pass-draft"
        className="catchmind-input catchmind-input--block"
        type="password"
        maxLength={64}
        autoComplete="new-password"
        placeholder="나중에 이 문제만 지울 때 사용 · 비워두면 닉네임만으로 삭제"
        value={deletePassDraft}
        onChange={(e) => setDeletePassDraft(e.target.value)}
      />
      <button
        type="button"
        className="catchmind-primary catchmind-primary--full"
        onClick={() => {
          const t = createAnswerDraft.trim();
          if (!t) {
            showToast("제시어를 입력해 주세요.");
            return;
          }
          const h = hintDraft.trim();
          const d = deletePassDraft.trim();
          navigate("/catchmind/new/draw", {
            state: {
              answer: t,
              ...(h ? { hint: h } : {}),
              ...(d ? { deletePassword: d } : {}),
            },
          });
          setCreateAnswerDraft("");
          setHintDraft("");
          setDeletePassDraft("");
        }}
      >
        그리기로 이동
      </button>
    </div>
  );
}

function CatchMindCreateDraw(): ReactNode {
  const navigate = useNavigate();
  const location = useLocation();
  const { toast, publishDrawing, canvasRef, drawingHistoryRef, loading } =
    useCatchMind();
  const navState = location.state as
    | { answer?: string; hint?: string; deletePassword?: string }
    | null
    | undefined;
  const answer = navState?.answer ?? "";
  const hint = navState?.hint?.trim() ?? "";
  const deletePassword = navState?.deletePassword?.trim() ?? "";

  if (!answer.trim()) {
    return <Navigate to="/catchmind/new" replace />;
  }

  return (
    <div className="catchmind catchmind--draw-screen">
      {toast && (
        <div className="catchmind-toast" role="status">
          {toast}
        </div>
      )}
      <button
        type="button"
        className="catchmind-back"
        onClick={() => navigate(-1)}
      >
        ← 제시어
      </button>
      <p className="catchmind-draw-prompt" aria-label="제시어">
        <strong>{answer}</strong>
      </p>
      {hint ? (
        <p className="catchmind-draw-hint-note">
          힌트: <span>{hint}</span>
        </p>
      ) : null}
      <DrawingCanvas
        canvasRef={canvasRef}
        className="catchmind-canvas"
        brushHistoryRef={drawingHistoryRef}
      />
      <div className="catchmind-draw-actions">
        <button
          type="button"
          className="catchmind-secondary"
          disabled={loading}
          onClick={() => drawingHistoryRef.current?.clearHistory()}
        >
          지우기
        </button>
        <button
          type="button"
          className="catchmind-primary"
          disabled={loading}
          onClick={() =>
            void publishDrawing(
              answer,
              hint || undefined,
              deletePassword || undefined,
            )
          }
        >
          생성
        </button>
      </div>
    </div>
  );
}

/**
 * `/catchmind/*` 아래에 두고 쓰는 중첩 라우트.
 * 브라우저·시스템 뒤로가기가 히스토리 스택과 맞습니다.
 */
export function CatchMindApp(): ReactNode {
  return (
    <Routes>
      <Route element={<CatchMindLayout />}>
        <Route index element={<CatchMindIndex />} />
        <Route path="pick" element={<CatchMindPick />} />
        <Route path="lobby" element={<CatchMindLobby />} />
        <Route path="play/:gameId" element={<CatchMindPlay />} />
        <Route path="new" element={<CatchMindCreatePrompt />} />
        <Route path="new/draw" element={<CatchMindCreateDraw />} />
      </Route>
    </Routes>
  );
}