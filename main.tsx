import { createRoot } from "react-dom/client";
import "@fontsource-variable/noto-sans-thai";
import "./style.css";
import { Admin } from "./workspace.tsx";

const root = document.getElementById("app");
if (!root) throw new Error("Missing admin root element");
createRoot(root).render(<Admin />);
