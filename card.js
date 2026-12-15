"use strict";

// Page elements used by the editor and share panel
const share = document.getElementById("share");
const shareLink = document.getElementById("share-link");
const shareStatus = document.getElementById("share-status");
const qrCanvas = document.getElementById("card-qr");
const downloadQr = document.getElementById("download-qr");
const form = document.getElementById("card-form");
const formStatus = document.getElementById("form-status");
const saveContact = document.getElementById("save-contact");

const toggle = document.querySelector("#toggle");

// SVG paths for the interface icons
const icons = {
  card: "M2 4h20v16H2z M6 9h3v3H6z M6 16h4 M14 10h4 M14 14h4",
  user: "M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M4 21v-2a8 6 0 0 1 16 0v2",
  grid: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  qr: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h3v3h4v4 M14 20v1 M21 14v1",
  phone: "M4 3h4l2 5-3 3q2 4 6 6l3-3 5 2v4q0 3-7 0Q4 16 3 6q0-3 1-3Z",
  mobile: "M6 2h12v20H6z M11 19h2",
  email: "M2 5h20v14H2z M2 6l10 7 10-7",
  website: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M2 12h20 M12 2q-9 10 0 20 9-10 0-20",
  address: "M12 22Q4 14 4 10a8 8 0 1 1 16 0q0 4-8 12 M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  save: "M12 3v12m-5-5 5 5 5-5 M4 15v6h16v-6",
  share:
    "M9 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M21 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M21 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M9 11l6-5 M9 13l6 5",
};
function icon(key) {
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[key]}"/></svg>`;
}
document
  .querySelectorAll("[data-icon]")
  .forEach((el) => (el.innerHTML = icon(el.dataset.icon)));

// Draw the curved lines on the card background.
for (let i = 0; i < 28; i++) {
  document
    .querySelector("#waves")
    .insertAdjacentHTML(
      "beforeend",
      `<path d="M-10 ${202 + i * 6} C70 ${345 + i * 2} 145 ${165 + i * 8} 215 ${250 + i * 5}"/>`,
    );
}

let contactObjectUrl;
let sharedCard;

// Read the same fields from either the form or a shared link.
function readCard(params) {
  const template = params.get("template");
  const card = { template: ["minimal", "warna"].includes(template) ? template : "korporat" };
  for (const input of form.querySelectorAll("[maxlength]")) {
    const value = params
      .get(input.name)
      ?.replace(/[\r\n]/g, " ")
      .trim();
    if (value && value.length <= input.maxLength) card[input.name] = value;
  }
  if (!card.phone) delete card.ext;
  return card;
}

function hasRequiredDetails(card) {
  return card.name && (card.phone || card.mobile || card.email);
}

// Store the card details after # so the link works on GitHub Pages.
function cardUrl(card) {
  const url = new URL(window.location.href);
  url.search = "";
  url.hash = card ? new URLSearchParams(card).toString() : "";
  return url;
}

// Turn the share link into a QR code and a downloadable PNG.
function drawQr() {
  const url = shareLink.value;
  downloadQr.hidden = true;
  qrCanvas.hidden = true;
  shareStatus.textContent = "";

  try {
    const qr = qrcode(0, "M");
    qr.addData(url);
    qr.make();

    const modules = qr.getModuleCount();
    const border = 4;
    const scale = 8;
    const size = (modules + border * 2) * scale;
    qrCanvas.width = size;
    qrCanvas.height = size;

    const context = qrCanvas.getContext("2d");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, size, size);
    context.fillStyle = "#000";

    for (let row = 0; row < modules; row++) {
      for (let column = 0; column < modules; column++) {
        if (qr.isDark(row, column)) {
          context.fillRect((column + border) * scale, (row + border) * scale, scale, scale);
        }
      }
    }

    downloadQr.href = qrCanvas.toDataURL("image/png");
    qrCanvas.hidden = false;
    downloadQr.hidden = false;
  } catch {
    shareStatus.textContent =
      "Kod QR gagal dijana. Pendekkan maklumat atau gunakan pautan kad.";
  }
}

// Escape punctuation used by the vCard file format.
function escapeVCard(value) {
  return value.replace(/\\/g, "\\\\").replace(/[;,]/g, "\\$&");
}

// Wrap long lines at 75 bytes without splitting a character.
function foldVCardLine(line) {
  const encoder = new TextEncoder();
  let folded = "";
  let bytes = 0;

  for (const character of line) {
    const length = encoder.encode(character).length;
    if (bytes + length > 75) {
      folded += "\r\n ";
      bytes = 1;
    }
    folded += character;
    bytes += length;
  }
  return folded;
}

// Build the .vcf file using only the details provided.
function setContactDownload(card) {
  if (contactObjectUrl) URL.revokeObjectURL(contactObjectUrl);
  contactObjectUrl = null;
  if (!card) {
    saveContact.removeAttribute("href");
    return;
  }

  const name = escapeVCard(card.name);
  const lines = ["BEGIN:VCARD", "VERSION:3.0", `FN:${name}`, `N:;${name};;;`];
  if (card.organisation || card.unit) {
    const org = escapeVCard(card.organisation || "");
    lines.push("ORG:" + org + (card.unit ? ";" + escapeVCard(card.unit) : ""));
  }
  if (card.mobile) lines.push("TEL;TYPE=CELL:" + escapeVCard(card.mobile));
  if (card.address) lines.push("ADR;TYPE=WORK:;;" + escapeVCard(card.address) + ";;;;");
  if (card.website) {
    const site = /^https?:\/\//i.test(card.website) ? card.website : "https://" + card.website;
    lines.push("URL:" + site);
  }
  if (card.role) lines.push(`TITLE:${escapeVCard(card.role)}`);
  if (card.phone)
    lines.push(`TEL;TYPE=WORK:${escapeVCard(card.phone + (card.ext ? " x" + card.ext : ""))}`);
  if (card.email) lines.push(`EMAIL:${escapeVCard(card.email)}`);
  lines.push("END:VCARD");
  const contents = lines.map(foldVCardLine).join("\r\n") + "\r\n";
  contactObjectUrl = URL.createObjectURL(
    new Blob([contents], { type: "text/vcard;charset=utf-8" }),
  );
  saveContact.href = contactObjectUrl;
}

function setSharePanelOpen(open) {
  share.hidden = !open;
  toggle.setAttribute("aria-expanded", String(open));
}

// Show initials and contact details on the card. Placeholders stay here.
function renderPreview(card) {
  document.querySelector("#card").className = card.template;
  const avatar = document.querySelector("#avatar");
  if (card.name) {
    avatar.textContent = card.name
      .split(/\s+/)
      .slice(0, 2)
      .map((word) => Array.from(word)[0])
      .join("")
      .toUpperCase();
  } else avatar.innerHTML = icon("user");

  document.querySelector("#person").textContent = card.name || "Nama Anda";
  for (const key of ["organisation", "role", "unit"]) {
    document.getElementById(key).textContent = card[key] || "";
  }
  const contacts = document.querySelector("#contacts");
  contacts.replaceChildren();
  for (const key of ["phone", "mobile", "email", "address", "website"]) {
    if (!card[key]) continue;
    const row = document.createElement("div");
    row.innerHTML = icon(key);
    const value = document.createElement("span");
    value.textContent = card[key] + (key === "phone" && card.ext ? " samb. " + card.ext : "");
    row.append(value);
    contacts.append(row);
  }
}

// Only allow downloads and sharing when the card is complete.
function updateActions(card) {
  const fields = form.elements;
  fields.namedItem("name").setCustomValidity(card.name ? "" : "Masukkan nama penuh.");
  fields.phone.setCustomValidity(
    card.phone || card.mobile || card.email
      ? ""
      : "Masukkan nombor telefon pejabat, telefon peribadi atau e-mel.",
  );
  const valid = sharedCard || (hasRequiredDetails(card) && form.checkValidity());
  setContactDownload(valid ? card : null);
  shareLink.value = valid ? cardUrl(card).href : "";
  formStatus.textContent = "";
  if (!valid) setSharePanelOpen(false);
  else if (!share.hidden) drawQr();
}

function render() {
  const card = sharedCard || readCard(new FormData(form));
  renderPreview(card);
  updateActions(card);
}

// Open a shared card if the link contains valid details. Otherwise show the editor.
function loadCard() {
  const hash = location.hash.slice(1);
  const card = readCard(new URLSearchParams(hash));
  sharedCard = hasRequiredDetails(card) ? card : null;
  document.body.classList.toggle("shared", !!sharedCard);
  document.title = sharedCard ? card.name + " | vCard" : "Bina kad digital | vCard";
  setSharePanelOpen(false);
  render();
}

function openShare() {
  if (!sharedCard && !form.reportValidity()) return;
  setSharePanelOpen(true);
  drawQr();
  if (location.protocol === "file:")
    shareStatus.textContent = "Gunakan GitHub Pages untuk berkongsi pautan ini.";
  share.scrollIntoView({ block: "nearest" });
}

// Update the preview as the user types.
form.addEventListener("input", render);
form.addEventListener("submit", (event) => {
  event.preventDefault();
  openShare();
});
toggle.addEventListener("click", () =>
  share.hidden ? openShare() : setSharePanelOpen(false),
);
saveContact.addEventListener("click", () => {
  if (!sharedCard) form.reportValidity();
});
saveContact.addEventListener("keydown", (event) => {
  if (!saveContact.href && event.key === "Enter") form.reportValidity();
});

document.getElementById("copy-link").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(shareLink.value);
    shareStatus.textContent = "Pautan telah disalin.";
  } catch {
    shareLink.select();
    shareStatus.textContent = "Salin pautan daripada ruangan di atas.";
  }
});

loadCard();
window.addEventListener("hashchange", loadCard);
