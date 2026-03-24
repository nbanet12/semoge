/**
 * 게임에서 쓰는 호환 자모 (된소리는 같은 자모 2회로 조합, 예: ㄲ = ㄱ+ㄱ)
 * 순서 = 화면 키보드 배열
 */
export const KEYBOARD_ORDER: readonly string[] = [
  "ㅂ",
  "ㅈ",
  "ㄷ",
  "ㄱ",
  "ㅅ",
  "ㅛ",
  "ㅕ",
  "ㅑ",
  "ㅁ",
  "ㄴ",
  "ㅇ",
  "ㄹ",
  "ㅎ",
  "ㅗ",
  "ㅓ",
  "ㅏ",
  "ㅣ",
  "ㅋ",
  "ㅌ",
  "ㅊ",
  "ㅍ",
  "ㅠ",
  "ㅜ",
  "ㅡ",
];

export const ALLOWED_JAMO = new Set<string>(KEYBOARD_ORDER);

/** 한 줄에 8개씩 */
export function keyboardRows(): string[][] {
  const rows: string[][] = [];
  const line = 8;
  for (let i = 0; i < KEYBOARD_ORDER.length; i += line) {
    rows.push(KEYBOARD_ORDER.slice(i, i + line) as string[]);
  }
  return rows;
}

/**
 * 두벌식 배열 자판: Physical KeyCode → 위 허용 자모
 * (영문 배열일 때도 동일 키 위치로 입력되도록)
 */
export const DUBEOLSIK_CODE_TO_JAMO: Record<string, string> = {
  KeyQ: "ㅂ",
  KeyW: "ㅈ",
  KeyE: "ㄷ",
  KeyR: "ㄱ",
  KeyT: "ㅅ",
  KeyY: "ㅛ",
  KeyU: "ㅕ",
  KeyI: "ㅑ",
  KeyA: "ㅁ",
  KeyS: "ㄴ",
  KeyD: "ㅇ",
  KeyF: "ㄹ",
  KeyG: "ㅎ",
  KeyH: "ㅗ",
  KeyJ: "ㅓ",
  KeyK: "ㅏ",
  KeyL: "ㅣ",
  KeyZ: "ㅋ",
  KeyX: "ㅌ",
  KeyC: "ㅊ",
  KeyV: "ㅍ",
  KeyB: "ㅠ",
  KeyN: "ㅜ",
  KeyM: "ㅡ",
};

export function jamoFromKeyEvent(e: KeyboardEvent): string | null {
  if (e.ctrlKey || e.metaKey || e.altKey) return null;

  const k = e.key;
  if (k.length === 1 && ALLOWED_JAMO.has(k)) return k;

  const fromCode = DUBEOLSIK_CODE_TO_JAMO[e.code];
  if (fromCode && ALLOWED_JAMO.has(fromCode)) return fromCode;

  return null;
}
