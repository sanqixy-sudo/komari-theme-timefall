import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ command, mode }) => {
  const { VITE_API_TARGET: target } = loadEnv(mode, process.cwd(), "VITE_");
  return {
    base: command === "build" ? "/themes/Timefall/dist/" : "/",
    server: {
      proxy: target ? {
        "/api": { target, changeOrigin: true, ws: true, rewriteWsOrigin: true },
        "/admin": { target, changeOrigin: true },
      } : undefined,
    },
  };
});
