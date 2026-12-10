import { refreshCatalog } from "./refresh";

async function main() {
  const catalogs = await refreshCatalog();
  console.log(
    catalogs.map((rows) => ({
      section: rows[0].catalogSection,
      rows: rows.length,
      readme: rows.filter((mod) => mod.sourceStatus === "readme").length,
      folder: rows.filter((mod) => mod.sourceStatus === "folder").length,
      unavailable: rows.filter((mod) => mod.sourceStatus === "unavailable").length,
    })),
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
