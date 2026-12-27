/**
 * Zaagplan — bestanden openen en opslaan in de browser (Blob + anchor, zoals
 * `importExport.exportProject`) en een bestandskiezer voor openen.
 */

export function downloadTekst(naam: string, inhoud: string, type: string): void {
  const blob = new Blob([inhoud], { type });
  downloadBlob(naam, blob);
}

export function downloadBlob(naam: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = naam;
  a.click();
  URL.revokeObjectURL(url);
}

/** Open een bestandskiezer en lever de tekst van het gekozen bestand; null bij annuleren. */
export function kiesTekstBestand(accept: string): Promise<{ naam: string; tekst: string } | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) {
        resolve(null);
        return;
      }
      const reader = new FileReader();
      reader.onload = () => resolve({ naam: file.name, tekst: String(reader.result ?? "") });
      reader.onerror = () => resolve(null);
      reader.readAsText(file);
    };
    input.click();
  });
}

export function veiligeBestandsnaam(naam: string, terugval: string): string {
  const s = naam.replace(/[^a-zA-Z0-9_\-\s]/g, "").trim();
  return s || terugval;
}
