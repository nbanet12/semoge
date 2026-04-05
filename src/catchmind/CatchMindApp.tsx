import { useCallback, useEffect, useRef, useState } from "react";
import { issueNewPlayerId } from "../game/playerProfile";
import { isSupabaseConfigured } from "../lib/supabaseClient";
import {
  canvasToImageBlob,
  clearDrawingCanvas,
  DrawingCanvas,
} from "./DrawingCanvas";
import {
  createCatchmindGame,
  getCatchmindGame,
  getDrawingPublicUrl,
  listCatchmindGames,
  listGuessesForGame,
  submitCatchmindGuess,
  uploadDrawing,
} from "./catchmindApi";
import { CATCHMIND_NICKNAMES } from "./nicknames";
import type { CatchmindGameRow, CatchmindGuessRow } from "./types";
import "./catchmind.css";

const DISPLAY_NAME_KEY = "catchmind-display-name";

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

type Screen =
  | { type: "pick" }
  | { type: "lobby" }
  | { type: "play"; gameId: string }
  | { type: "create-prompt" }
  | { type: "create-draw"; answer: string };

export function CatchMindApp() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [screen, setScreen] = useState<Screen>(() => {
    const saved = loadCatchmindDisplayName().trim();
    return saved ? { type: "lobby" } : { type: "pick" };
  });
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

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2800);
  }, []);

  const configured = isSupabaseConfigured();

  const refreshLobby = useCallback(async () => {
    if (!configured) return;
    setLoading(true);
    try {
      const list = await listCatchmindGames();
      setLobbyGames(list);
    } catch (e) {
      showToast(
        e instanceof Error ? e.message : "목록을 불러오지 못했습니다.",
      );
    } finally {
      setLoading(false);
    }
  }, [configured, showToast]);

  useEffect(() => {
    if (!configured) return;
    if (screen.type === "lobby") void refreshLobby();
  }, [configured, screen.type, refreshLobby]);

  const pickNickname = useCallback(
    (name: string) => {
      const n = name.trim();
      if (!n) return;
      saveCatchmindDisplayName(n);
      setDisplayName(n);
      setScreen({ type: "lobby" });
    },
    [],
  );

  const openGame = useCallback(
    async (gameId: string) => {
      if (!configured) return;
      setLoading(true);
      try {
        const g = await getCatchmindGame(gameId);
        if (!g) {
          showToast("게임을 찾을 수 없습니다.");
          return;
        }
        setPlayGame(g);
        if (g.status === "solved") {
          const gs = await listGuessesForGame(gameId);
          setGuesses(gs);
        } else {
          setGuesses([]);
        }
        setGuessDraft("");
        setScreen({ type: "play", gameId });
      } catch (e) {
        showToast(
          e instanceof Error ? e.message : "게임 정보를 불러오지 못했습니다.",
        );
      } finally {
        setLoading(false);
      }
    },
    [configured, showToast],
  );

  const sendGuess = useCallback(async () => {
    if (!configured || screen.type !== "play" || !playGame) return;
    const text = guessDraft.trim();
    if (!text) {
      showToast("정답을 입력해 주세요.");
      return;
    }
    const name = displayName.trim();
    if (!name) {
      showToast("닉네임을 먼저 선택해 주세요.");
      setScreen({ type: "pick" });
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
        showToast(
          res.alreadySolved ? "이미 풀린 문제입니다." : "정답입니다!",
        );
        const g = await getCatchmindGame(playGame.id);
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
    screen,
    playGame,
    guessDraft,
    displayName,
    showToast,
  ]);

  const publishDrawing = useCallback(async () => {
    if (!configured || screen.type !== "create-draw") return;
    const answer = screen.answer.trim();
    if (!answer) {
      showToast("제시어가 비었습니다.");
      return;
    }
    const author = displayName.trim();
    if (!author) {
      showToast("닉네임을 먼저 선택해 주세요.");
      setScreen({ type: "pick" });
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) return;
    setLoading(true);
    try {
      const blob = await canvasToImageBlob(canvas);
      const gameId = issueNewPlayerId();
      const path = await uploadDrawing(gameId, blob);
      await createCatchmindGame({
        id: gameId,
        authorDisplayName: author,
        answerText: answer,
        drawingStoragePath: path,
      });
      showToast("퀴즈가 올라갔어요!");
      setScreen({ type: "lobby" });
      void refreshLobby();
    } catch (e) {
      showToast(
        e instanceof Error ? e.message : "저장에 실패했습니다.",
      );
    } finally {
      setLoading(false);
    }
  }, [configured, screen, displayName, showToast, refreshLobby]);

  if (!configured) {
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

  if (screen.type === "pick") {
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

  if (screen.type === "lobby") {
    return (
      <div className="catchmind">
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
            onClick={() => setScreen({ type: "pick" })}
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
            onClick={() => setScreen({ type: "create-prompt" })}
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
            const desc =
              g.status === "solved"
                ? `${g.solved_by_display_name ?? "누군가"}님이 맞힌 그림이에요.`
                : `${g.author_display_name}님이 낸 문제 — 아직 안 풀렸어요.`;
            return (
              <li key={g.id}>
                <button
                  type="button"
                  className="catchmind-game-card"
                  onClick={() => void openGame(g.id)}
                >
                  <div className="catchmind-game-card-thumb-wrap">
                    <img
                      src={thumbUrl}
                      alt=""
                      className="catchmind-game-card-thumb"
                      loading="lazy"
                      decoding="async"
                    />
                    <span
                      className={
                        g.status === "solved"
                          ? "catchmind-tag catchmind-tag--done catchmind-tag--float"
                          : "catchmind-tag catchmind-tag--open catchmind-tag--float"
                      }
                    >
                      {g.status === "solved" ? "완료" : "진행중"}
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
                    </div>
                    <p className="catchmind-game-card-desc">{desc}</p>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    );
  }

  if (screen.type === "play" && playGame) {
    const imageUrl = getDrawingPublicUrl(playGame.drawing_storage_path);
    const solved = playGame.status === "solved";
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
          onClick={() => {
            setPlayGame(null);
            setScreen({ type: "lobby" });
            void refreshLobby();
          }}
        >
          ← 목록
        </button>
        <div className="catchmind-draw-wrap">
          <img
            src={imageUrl}
            alt="출제 그림"
            className="catchmind-draw-img"
          />
        </div>
        {solved && (
          <div className="catchmind-solved-banner">
            <p>
              정답: <strong>{playGame.answer_text ?? "—"}</strong>
            </p>
            {playGame.solved_by_display_name && (
              <p className="catchmind-solver">
                맞춤: {playGame.solved_by_display_name}
              </p>
            )}
          </div>
        )}
        {!solved && (
          <div className="catchmind-guess">
            <label className="catchmind-label" htmlFor="guess-input">
              정답 맞히기
            </label>
            <input
              id="guess-input"
              className="catchmind-input"
              type="text"
              autoComplete="off"
              placeholder="제시어를 입력"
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
        )}
        {solved && guesses.length > 0 && (
          <div className="catchmind-guess-list">
            <h3 className="catchmind-subtitle">제출된 정답</h3>
            <ol>
              {guesses.map((x) => (
                <li key={x.id}>
                  <span className="catchmind-guess-name">
                    {x.guesser_display_name}
                  </span>
                  <span className="catchmind-guess-text">{x.guess_text}</span>
                  {x.is_correct && (
                    <span className="catchmind-correct-mark">O</span>
                  )}
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    );
  }

  if (screen.type === "create-prompt") {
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
          onClick={() => setScreen({ type: "lobby" })}
        >
          ← 취소
        </button>
        <h2 className="catchmind-title">제시어</h2>
        <p className="catchmind-lead">
          다른 사람이 맞출 단어·구를 정해 주세요.
        </p>
        <input
          className="catchmind-input catchmind-input--block"
          type="text"
          maxLength={80}
          placeholder="예: 초코파이"
          value={createAnswerDraft}
          onChange={(e) => setCreateAnswerDraft(e.target.value)}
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
            setScreen({ type: "create-draw", answer: t });
            setCreateAnswerDraft("");
          }}
        >
          그리기로 이동
        </button>
      </div>
    );
  }

  if (screen.type === "create-draw") {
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
          onClick={() => {
            setCreateAnswerDraft(screen.answer);
            setScreen({ type: "create-prompt" });
          }}
        >
          ← 제시어
        </button>
        <h2 className="catchmind-title">그림 그리기</h2>
        <p className="catchmind-lead">
          정답은 공개되지 않아요. 그린 뒤 생성하면 퀴즈로 올라갑니다.
        </p>
        <p className="catchmind-answer-hint">
          제시어: <strong>{screen.answer}</strong>
        </p>
        <DrawingCanvas canvasRef={canvasRef} className="catchmind-canvas" />
        <div className="catchmind-draw-actions">
          <button
            type="button"
            className="catchmind-secondary"
            disabled={loading}
            onClick={() => clearDrawingCanvas(canvasRef.current)}
          >
            지우기
          </button>
          <button
            type="button"
            className="catchmind-primary"
            disabled={loading}
            onClick={() => void publishDrawing()}
          >
            생성
          </button>
        </div>
      </div>
    );
  }

  return null;
}
