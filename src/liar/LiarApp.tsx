import type { ReactNode } from "react";
import "./liar.css";

/** 임시: 라이어 게임 본편은 준비 중 (배포 이미지에도 Spring liar-server 미포함) */
export function LiarApp(): ReactNode {
  return (
    <div className="liar liar-coming">
      <p className="liar-coming-text" aria-live="polite">
        커밍쑨!!
      </p>
    </div>
  );
}
