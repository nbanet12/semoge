import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MutableRefObject,
  type Ref,
} from "react";

/** 그리기용 팔레트 (배경 흰색과 대비 나는 색) */
export const DRAW_BRUSH_COLORS: readonly string[] = [
  "#1a1a1b",
  "#e03131",
  "#1971c2",
  "#2f9e44",
  "#f08c00",
  "#7950f2",
  "#087f5b",
  "#c2255c",
];

type Props = {
  className?: string;
  canvasRef?: Ref<HTMLCanvasElement>;
  width?: number;
  height?: number;
};

/** 흰 배경 위에 그리기. `canvasRef`로 DOM 노출 */
export function DrawingCanvas({
  className,
  canvasRef,
  width = 320,
  height = 320,
}: Props) {
  const localRef = useRef<HTMLCanvasElement | null>(null);
  const strokeColorRef = useRef<string>(DRAW_BRUSH_COLORS[0] ?? "#1a1a1b");
  const [selectedColor, setSelectedColor] = useState(() => strokeColorRef.current);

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
      ctx.strokeStyle = strokeColorRef.current;
      ctx.lineWidth = 3.5;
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
    ctx.fillStyle = "#ffffff";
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
    strokeColorRef.current = hex;
    setSelectedColor(hex);
  }, []);

  return (
    <div className="catchmind-draw-block">
      <div
        className="catchmind-color-bar"
        role="toolbar"
        aria-label="붓 색상"
      >
        {DRAW_BRUSH_COLORS.map((hex) => (
          <button
            key={hex}
            type="button"
            className={
              selectedColor === hex
                ? "catchmind-swatch catchmind-swatch--on"
                : "catchmind-swatch"
            }
            style={{ backgroundColor: hex }}
            aria-label={`색상 선택`}
            aria-pressed={selectedColor === hex}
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
  ctx.fillStyle = "#ffffff";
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
