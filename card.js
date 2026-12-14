"use strict";

const share = document.getElementById("share");
const shareLink = document.getElementById("share-link");
const shareStatus = document.getElementById("share-status");
const qrCanvas = document.getElementById("card-qr");
const downloadQr = document.getElementById("download-qr");
const builder = document.getElementById("builder");
const form = document.getElementById("card-form");
const formStatus = document.getElementById("form-status");
const saveContact = document.getElementById("save-contact");

const sample = {
  name: document.getElementById("card-name").textContent,
  role: document.getElementById("card-role").textContent,
  organisation: document.getElementById("organisation").textContent,
  phone: document.getElementById("card-phone").textContent,
  email: document.getElementById("card-email").textContent,
};
const limits = { name: 100, role: 100, organisation: 100, phone: 30, email: 120 };
let contactObjectUrl;

function readCard(params) {
  const card = {};
  for (const [field, maxLength] of Object.entries(limits)) {
    card[field] = (params.get(field) ?? "").replace(/[\r\n]/g, " ").trim();
    if (card[field].length > maxLength) return null;
  }
  return card.name && (card.phone || card.email) ? card : null;
}

function cardUrl(card) {
  const url = new URL(window.location.href);
  url.search = "";
  url.hash = card ? new URLSearchParams(card).toString() : "";
  return url;
}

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
    shareStatus.textContent = "QR tak dapat dijana. Pendekkan maklumat atau gunakan link kad.";
  }
}

function escapeVCard(value) {
  return value.replace(/\\/g, "\\\\").replace(/[;,]/g, "\\$&");
}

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

function setContactDownload(card) {
  if (contactObjectUrl) URL.revokeObjectURL(contactObjectUrl);
  contactObjectUrl = null;
  if (!card) {
    saveContact.href = "contact.vcf";
    return;
  }

  const name = escapeVCard(card.name);
  const lines = ["BEGIN:VCARD", "VERSION:3.0", `FN:${name}`, `N:;${name};;;`];
  if (card.organisation) lines.push(`ORG:${escapeVCard(card.organisation)}`);
  if (card.role) lines.push(`TITLE:${escapeVCard(card.role)}`);
  if (card.phone) lines.push(`TEL:${escapeVCard(card.phone)}`);
  if (card.email) lines.push(`EMAIL:${escapeVCard(card.email)}`);
  lines.push("END:VCARD");
  const contents = lines.map(foldVCardLine).join("\r\n") + "\r\n";
  contactObjectUrl = URL.createObjectURL(new Blob([contents], { type: "text/vcard;charset=utf-8" }));
  saveContact.href = contactObjectUrl;
}

function showCard(customCard, url) {
  const card = customCard ?? sample;
  document.title = `${card.name} | vCard`;
  for (const [field, value] of Object.entries(card)) {
    const element = document.getElementById(field === "organisation" ? field : `card-${field}`);
    element.textContent = value;
    element.hidden = !value;
  }
  document.getElementById("phone-label").hidden = !card.phone;
  document.getElementById("email-label").hidden = !card.email;
  document.getElementById("card-avatar").textContent = card.name.split(/\s+/u)
    .slice(0, 2).map(word => Array.from(word)[0]).join("").toUpperCase();

  setContactDownload(customCard);
  shareLink.value = url.href;
  if (share.open) drawQr();
}

function loadCard() {
  const hash = window.location.hash.slice(1);
  const card = hash.length <= 4500 ? readCard(new URLSearchParams(hash)) : null;
  showCard(card, cardUrl(card));
}

form.addEventListener("submit", event => {
  event.preventDefault();
  const card = readCard(new URLSearchParams(new FormData(form)));
  if (!card) {
    formStatus.textContent = "Isi nama dan sekurang-kurangnya satu nombor telefon atau e-mel.";
    return;
  }

  const url = cardUrl(card);
  if (url.href.length > 1800) {
    formStatus.textContent = "Maklumat terlalu panjang untuk dikongsi sebagai QR. Pendekkan maklumat kad.";
    return;
  }
  if (!["http:", "https:"].includes(url.protocol)) {
    formStatus.textContent = "Buka laman melalui GitHub Pages untuk jana link yang boleh dikongsi.";
    return;
  }

  window.history.replaceState(null, "", url);
  formStatus.textContent = "";
  builder.open = false;
  showCard(card, url);
  share.open = true;
  share.scrollIntoView({ block: "nearest" });
});

share.addEventListener("toggle", () => {
  if (share.open) drawQr();
});

document.getElementById("copy-link").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(shareLink.value);
    shareStatus.textContent = "Link dah disalin.";
  } catch {
    shareLink.select();
    shareStatus.textContent = "Salin link daripada ruangan di atas.";
  }
});

loadCard();
window.addEventListener("hashchange", loadCard);
share.hidden = false;
builder.hidden = false;
