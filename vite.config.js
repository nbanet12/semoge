import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { relayRankingsApiPlugin } from "./vite-plugin-relay-rankings";
// GitHub Pages: repo name에 맞게 base 설정 (루트 도메인이면 '/')
export default defineConfig({
    base: "/all_games_kkodle/",
    plugins: [react(), relayRankingsApiPlugin()],
});
