import { fileURLToPath } from "node:url";

// Both src/config and dist/config are two levels below the backend directory.
export const pyqMediaDirectory = fileURLToPath(new URL("../../public/pyq/", import.meta.url));
