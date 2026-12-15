import { createRoot } from "react-dom/client";
import "./index.css";

const root = createRoot(document.getElementById("root")!);
if (import.meta.env.VITE_PF_PRAYERS_INTERNAL === "1") {
  void import("./pages/PrayersInternal").then(({ default: PrayersInternal }) => root.render(<PrayersInternal />));
} else {
  void import("./App").then(({ default: App }) => root.render(<App />));
}
