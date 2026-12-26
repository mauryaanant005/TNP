import path from "path";
import react from "@vitejs/plugin-react-swc";
import { defineConfig, loadEnv } from "vite";

export default ({ mode }: { mode: string }) => {
  const env = loadEnv(mode, process.cwd());
  const API_URL = `${env.VITE_SERVER_URL ?? "http://localhost:8000"}`;

  return defineConfig({
    plugins: [react()],
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
    server: {
      proxy: {
        "/api": {
          target: API_URL,
          changeOrigin: true,
          secure: false,
        },
        "/auth": {
          target: API_URL,
          changeOrigin: true,
          secure: false,
        },
        "/static": {
          target: API_URL,
          changeOrigin: true,
          secure: false,
        },
      },
    },
    build: {
      outDir: "build",
      assetsDir: "assets",
      rollupOptions: {
        output: {
          manualChunks(id) {
            const normalized = id.replace(/\\/g, "/");
            if (normalized.includes("node_modules/")) {
              if (normalized.includes("/@mui/") || normalized.includes("/@emotion/")) return "vendor-mui";
              if (normalized.includes("/recharts/") || normalized.includes("/d3-")) return "vendor-recharts";
              if (normalized.includes("/chart.js/") || normalized.includes("/react-chartjs-2/")) return "vendor-chartjs";
              if (normalized.includes("/jodit") || normalized.includes("/quill")) return "vendor-editors";
              if (normalized.includes("/xlsx/")) return "vendor-xlsx";
              if (normalized.includes("/jspdf/") || normalized.includes("/html2canvas/") || normalized.includes("/docx/")) {
                return "vendor-documents";
              }
              if (normalized.includes("/lucide-react/")) return "vendor-icons";
              if (normalized.includes("/@radix-ui/") || normalized.includes("/@tanstack/")) return "vendor-ui";
              if (
                normalized.includes("/react-router") ||
                normalized.includes("/react-dom/") ||
                normalized.includes("/react/") ||
                normalized.includes("/scheduler/")
              ) {
                return "vendor-react";
              }
              return "vendor-misc";
            }
            if (normalized.includes("/src/pages/staff/")) return "pages-staff";
            if (normalized.includes("/src/pages/program_coordinator/")) return "pages-program-coord";
            if (normalized.includes("/src/pages/student/")) return "pages-student";
            if (normalized.includes("/src/pages/internship_officer/")) return "pages-internship";
          },
        },
      },
    },
  });
};
