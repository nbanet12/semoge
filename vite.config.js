import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { relayRankingsApiPlugin } from "./vite-plugin-relay-rankings";
// 배포 루트가 서브경로면 base: "/서브경로/" 로 바꾸면 됩니다.
export default defineConfig({
    base: "/",
    plugins: [react(), relayRankingsApiPlugin()],
});
