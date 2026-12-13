import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  // The board configs live beside the contracts, one folder up.
  server: { fs: { allow: [".."] } },
});
