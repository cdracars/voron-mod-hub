import { refreshCatalog } from "./refresh";

refreshCatalog().catch((error) => {
  console.error("Failed to parse README", error);
  process.exitCode = 1;
});
