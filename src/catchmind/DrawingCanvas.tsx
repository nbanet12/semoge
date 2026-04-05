import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MutableRefObject,
  type Ref,
} from "react";

const CANVAS_BG = "#ffffff";

/** 그리기용 팔레트 (흰색: 배경과 같아서 칠·지우기 겸용) */
export const DRAW_BRUSH_COLORS: readonly string[] = [
  "#1a1a1b",
  "#e03131",
  "#1971c2",
  "#2f9e44",
  "#f08c00",
  "#7950f2",
  "#087f5b",
  "#c2255c",
  CANVAS_BG,
];

/** 펜 굵기 슬라이더 (캔버스 좌표계 px) */
export const BRUSH_WIDTH_MIN = 2;
export const BRUSH_WIDTH_MAX = 14;
export const BRUSH_WIDTH_DEFAULT = 4;
export const BRUSH_WIDTH_STEP = 0.5;

type Props = {
  className?: string;
  canvasRef?: Ref<HTMLCanvasElement>;
  /** 지정 시 반응형 크기 대신 고정 */
  width?: number;
  height?: number;
};

function readResponsiveCanvasSize(): { width: number; height: number } {
  if (typeof window === "undefined") {
    return { width: 400, height: 560 };
  }
  const vw = window.innerWidth;
  /* 웹·태블릿에서 가로 확대 (세로는 세로 모드에서 과도하게 길어지지 않게 완만히) */
  if (vw >= 1200) return { width: 880, height: 600 };
  if (vw >= 1024) return { width: 760, height: 590 };
  if (vw >= 768) return { width: 640, height: 580 };
  if (vw >= 600) return { width: 520, height: 570 };
  if (vw >= 480) return { width: 480, height: 560 };
  return { width: 400, height: 560 };
}

function useResponsiveCanvasSize(
  fixedW: number | undefined,
  fixedH: number | undefined,
): { width: number; height: number } {
  const [size, setSize] = useState(() =>
    fixedW !== undefined && fixedH !== undefined
      ? { width: fixedW, height: fixedH }
      : readResponsiveCanvasSize(),
  );

  useEffect(() => {
    if (fixedW !== undefined && fixedH !== undefined) {
      setSize({ width: fixedW, height: fixedH });
      return;
    }
    const onResize = () => setSize(readResponsiveCanvasSize());
    onResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [fixedW, fixedH]);

  return size;
}

/** 흰 배경 위에 그리기. `canvasRef`로 DOM 노출 */
export function DrawingCanvas({
  className,
  canvasRef,
  width: widthProp,
  height: heightProp,
}: Props) {
  const { width, height } = useResponsiveCanvasSize(widthProp, heightProp);

  const localRef = useRef<HTMLCanvasElement | null>(null);
  const strokeColorRef = useRef<string>(DRAW_BRUSH_COLORS[0] ?? "#1a1a1b");
  const strokeWidthRef = useRef<number>(BRUSH_WIDTH_DEFAULT);
  /** 지우개 모드: 흰색으로 덮되 살짝 굵게 */
  const isEraserRef = useRef(false);
  const [selectedColor, setSelectedColor] = useState(() => strokeColorRef.current);
  const [brushWidth, setBrushWidth] = useState(BRUSH_WIDTH_DEFAULT);
  const [tool, setTool] = useState<"pen" | "eraser">("pen");

  const setBothRefs = useCallback(
    (node: HTMLCanvasElement | null) => {
      localRef.current = node;
      if (typeof canvasRef === "function") {
        canvasRef(node);
      } else if (canvasRef && typeof canvasRef === "object") {
        (canvasRef as MutableRefObject<HTMLCanvasElement | null>).current =
          node;
      }
    },
    [canvasRef],
  );

  const drawLine = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      x0: number,
      y0: number,
      x1: number,
      y1: number,
    ) => {
      ctx.save();
      const baseW = strokeWidthRef.current;
      if (isEraserRef.current) {
        ctx.strokeStyle = CANVAS_BG;
        ctx.lineWidth = baseW * 1.45;
      } else {
        ctx.strokeStyle = strokeColorRef.current;
        ctx.lineWidth = baseW;
      }
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      ctx.restore();
    },
    [],
  );

  useEffect(() => {
    const canvas = localRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = CANVAS_BG;
    ctx.fillRect(0, 0, width, height);
  }, [width, height]);

  useEffect(() => {
    const canvas = localRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let drawing = false;
    let lastX = 0;
    let lastY = 0;

    const pos = (ev: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      const scaleX = canvas.width / r.width;
      const scaleY = canvas.height / r.height;
      return {
        x: (ev.clientX - r.left) * scaleX,
        y: (ev.clientY - r.top) * scaleY,
      };
    };

    const onDown = (ev: PointerEvent) => {
      ev.preventDefault();
      canvas.setPointerCapture(ev.pointerId);
      drawing = true;
      const p = pos(ev);
      lastX = p.x;
      lastY = p.y;
    };

    const onMove = (ev: PointerEvent) => {
      if (!drawing) return;
      ev.preventDefault();
      const p = pos(ev);
      drawLine(ctx, lastX, lastY, p.x, p.y);
      lastX = p.x;
      lastY = p.y;
    };

    const onUp = (ev: PointerEvent) => {
      if (!drawing) return;
      ev.preventDefault();
      try {
        canvas.releasePointerCapture(ev.pointerId);
      } catch {
        /* ignore */
      }
      drawing = false;
    };

    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);
    return () => {
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
    };
  }, [drawLine, width, height]);

  const pickColor = useCallback((hex: string) => {
    isEraserRef.current = false;
    setTool("pen");
    strokeColorRef.current = hex;
    setSelectedColor(hex);
  }, []);

  const setPenTool = useCallback(() => {
    isEraserRef.current = false;
    setTool("pen");
  }, []);

  const setEraserTool = useCallback(() => {
    isEraserRef.current = true;
    setTool("eraser");
  }, []);

  const onWidthSlider = useCallback((value: number) => {
    strokeWidthRef.current = value;
    setBrushWidth(value);
  }, []);

  return (
    <div className="catchmind-draw-block">
      <div className="catchmind-width-row">
        <span className="catchmind-width-row-label" id="brush-width-label">
          굵기
        </span>
        <input
          className="catchmind-width-slider"
          type="range"
          min={BRUSH_WIDTH_MIN}
          max={BRUSH_WIDTH_MAX}
          step={BRUSH_WIDTH_STEP}
          value={brushWidth}
          aria-labelledby="brush-width-label"
          aria-valuemin={BRUSH_WIDTH_MIN}
          aria-valuemax={BRUSH_WIDTH_MAX}
          aria-valuenow={brushWidth}
          onChange={(e) =>
            onWidthSlider(Number.parseFloat(e.target.value) || BRUSH_WIDTH_DEFAULT)
          }
        />
      </div>
      <div className="catchmind-tool-row" role="toolbar" aria-label="펜·지우개">
        <button
          type="button"
          className={
            tool === "pen"
              ? "catchmind-tool-btn catchmind-tool-btn--on"
              : "catchmind-tool-btn"
          }
          aria-pressed={tool === "pen"}
          onClick={setPenTool}
        >
          펜
        </button>
        <button
          type="button"
          className={
            tool === "eraser"
              ? "catchmind-tool-btn catchmind-tool-btn--on"
              : "catchmind-tool-btn"
          }
          aria-pressed={tool === "eraser"}
          aria-label="지우개"
          onClick={setEraserTool}
        >
          지우개
        </button>
      </div>
      <div
        className="catchmind-color-bar"
        role="toolbar"
        aria-label="붓 색상"
      >
        {DRAW_BRUSH_COLORS.map((hex) => (
          <button
            key={hex}
            type="button"
            className={[
              "catchmind-swatch",
              hex.toLowerCase() === CANVAS_BG.toLowerCase()
                ? "catchmind-swatch--light"
                : "",
              tool === "pen" && selectedColor === hex
                ? "catchmind-swatch--on"
                : "",
            ]
              .filter(Boolean)
              .join(" ")}
            style={{ backgroundColor: hex }}
            aria-label={
              hex.toLowerCase() === CANVAS_BG.toLowerCase()
                ? "흰색"
                : "색상 선택"
            }
            aria-pressed={tool === "pen" && selectedColor === hex}
            onClick={() => pickColor(hex)}
          />
        ))}
      </div>
      <canvas
        ref={setBothRefs}
        className={className}
        width={width}
        height={height}
        style={{ touchAction: "none", width: "100%", height: "auto" }}
        aria-label="그림 그리기"
      />
    </div>
  );
}

export function clearDrawingCanvas(
  canvas: HTMLCanvasElement | null,
): void {
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.fillStyle = CANVAS_BG;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
}

export async function canvasToImageBlob(
  canvas: HTMLCanvasElement,
): Promise<Blob> {
  const attempts: { type: string; quality?: number }[] = [
    { type: "image/webp", quality: 0.88 },
    { type: "image/png" },
  ];
  for (const a of attempts) {
    const blob = await new Promise<Blob | null>((resolve) => {
      if (a.quality !== undefined) {
        canvas.toBlob((b) => resolve(b), a.type, a.quality);
      } else {
        canvas.toBlob((b) => resolve(b), a.type);
      }
    });
    if (blob && blob.size > 0) return blob;
  }
  throw new Error("이미지로 내보내지 못했습니다.");
}
