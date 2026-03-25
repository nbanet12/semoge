/**
 * 게임에서 쓰는 호환 자모 (된소리는 같은 자모 2회로 조합, 예: ㄲ = ㄱ+ㄱ)
 * 배열 순서 = 화면 키보드 행 (3행째는 자모만; 입력/삭제는 App에서 붙임)
 */
export const KEYBOARD_ROW_1: readonly string[] = [
  "ㅂ",
  "ㅈ",
  "ㄷ",
  "ㄱ",
  "ㅅ",
  "ㅛ",
  "ㅕ",
  "ㅑ",
];

export const KEYBOARD_ROW_2: readonly string[] = [
  "ㅁ",
  "ㄴ",
  "ㅇ",
  "ㄹ",
  "ㅎ",
  "ㅗ",
  "ㅓ",
  "ㅏ",
  "ㅣ",
];

export const KEYBOARD_ROW_3_JAMO: readonly string[] = [
  "ㅋ",
  "ㅌ",
  "ㅊ",
  "ㅍ",
  "ㅠ",
  "ㅜ",
  "ㅡ",
];

export const KEYBOARD_ORDER: readonly string[] = [
  ...KEYBOARD_ROW_1,
  ...KEYBOARD_ROW_2,
  ...KEYBOARD_ROW_3_JAMO,
];

export const ALLOWED_JAMO = new Set<string>(KEYBOARD_ORDER);

/** 화면용: 1·2행 전체 + 3행 자모만 (입력/삭제 버튼 제외) */
export function keyboardRows(): string[][] {
  return [
    [...KEYBOARD_ROW_1],
    [...KEYBOARD_ROW_2],
    [...KEYBOARD_ROW_3_JAMO],
  ];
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
