import { Buffer } from "buffer";
import { createRoot } from "react-dom/client";
import "@/app/globals.css";
import "./server";
import LegoApp from "@/components/LegoApp";
import { startFamily } from "./family-sync";

// Le code partagé avec l'ordinateur lit les photos avec Buffer
(globalThis as unknown as { Buffer: typeof Buffer }).Buffer = Buffer;
// Demande au téléphone de ne pas effacer les livrets et images quand il manque de place
void navigator.storage?.persist?.();

createRoot(document.getElementById("root")!).render(<LegoApp />);
startFamily();
