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

// Keep the diagnostics local to the editor. cardUrl clears the query string.
document.querySelector("#diagnostics").hidden =
  new URLSearchParams(location.search).get("debug") !== "1";
const toggle = document.querySelector("#toggle");

// SVG paths for the interface icons
const icons = {
  camera: "M3 7h4l2-3h6l2 3h4v13H3z M16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0",
  eye: "M2 12Q12 -3 22 12Q12 27 2 12Z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  copy: "M9 9h12v12H9z M5 15H3V3h12v2",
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
let sourcePhoto;
let sharedPhoto;
let processing = false;
let requestId = 0;
let qrTimer;
const photoInput = document.querySelector("#photo");
const photoMessage = document.querySelector("#photo-message");
const noPhotoButton = document.querySelector("#without-photo");
const qrState = document.querySelector("#qr-state");

// Read the same fields from either the form or a shared link.
function readCard(params) {
  const template = params.get("template");
  const card = { template: ["minimal", "warna"].includes(template) ? template : "korporat" };
  for (const input of form.querySelectorAll("[maxlength]")) {
    const value = params
      .get(input.name)
      ?.replace(/[\r\n]/g, " ")
      .trim();
    if (value && value.length > input.maxLength) return null;
    if (value) card[input.name] = value;
  }
  if (!card.phone) delete card.ext;
  return card;
}

function hasRequiredDetails(card) {
  return card && card.name && (card.phone || card.mobile || card.email);
}

// Short keys leave more space for the photo. Old full names still work.
const linkKeys = {
  template: "t",
  name: "n",
  role: "r",
  unit: "u",
  organisation: "o",
  phone: "p",
  ext: "x",
  mobile: "m",
  email: "e",
  address: "a",
  website: "w",
  photo: "i",
};

// Uppercase keys mark UTF-8 text packed as Base64URL. Ordinary links and
// older cards keep their original spelling and need no special decoding.
function linkParams(hash) {
  const params = new URLSearchParams(hash);
  for (const [field, key] of Object.entries(linkKeys)) {
    for (const value of params.getAll(key)) params.append(field, value);
    if (field === "photo" || field === "template") continue;
    const packed = params.get(key.toUpperCase());
    if (!packed || packed.length > 1400 || params.has(field)) continue;
    try {
      const raw = atob(packed.replaceAll("-", "+").replaceAll("_", "/"));
      const bytes = Uint8Array.from(raw, (char) => char.charCodeAt(0));
      params.set(field, new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    } catch {
      // Ignore malformed packed values without disrupting the remaining fields.
    }
  }
  const template = params.get("template");
  if (template === "m") params.set("template", "minimal");
  if (template === "w") params.set("template", "warna");
  return params;
}

// Store the card details after # so the link works on GitHub Pages.
function cardUrl(card) {
  const url = new URL(window.location.href);
  url.search = "";
  const params = new URLSearchParams();
  for (const [field, value] of Object.entries(card)) {
    if (field === "template" && value === "korporat") continue;
    const key = linkKeys[field];
    if (field !== "photo" && field !== "template" && /[^\w.* -]/.test(value)) {
      const bytes = new TextEncoder().encode(value);
      const packed = base64Url(btoa(String.fromCharCode(...bytes)));
      const ordinary = new URLSearchParams([[key, value]]).toString();
      if (packed.length + 2 < ordinary.length) {
        params.set(key.toUpperCase(), packed);
        continue;
      }
    }
    params.set(key, field === "template" ? value[0] : value);
  }
  url.hash = params.toString();
  return url;
}

// Turn the share link into a QR code and a downloadable PNG.
function drawQr() {
  clearTimeout(qrTimer);
  const url = shareLink.value;
  downloadQr.hidden = true;
  qrCanvas.hidden = true;
  shareStatus.textContent = "";

  try {
    if (!url || urlBytes(url) > QR_LIMIT) throw Error();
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
    qrState.textContent = "Berjaya dijana";
  } catch {
    qrState.textContent = "Gagal dijana";
    shareStatus.textContent =
      "Kod QR gagal dijana. Pendekkan maklumat atau gunakan pautan kad.";
    if (sourcePhoto && !sharedCard) {
      photoMessage.textContent = shareStatus.textContent;
      noPhotoButton.hidden = false;
    }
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
function setContactDownload(card, photo) {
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
  if (photo?.jpeg) lines.push("PHOTO;ENCODING=b;TYPE=JPEG:" + photo.jpeg);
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
function renderPreview(card, photo) {
  document.querySelector("#card").className = card.template;
  const avatar = document.querySelector("#avatar");
  if (photo) {
    const image = new Image();
    image.src = photo.src;
    image.alt = "";
    avatar.replaceChildren(image);
  } else if (card.name) {
    avatar.textContent = card.name
      .split(/\s+/)
      .slice(0, 2)
      .map((word) => Array.from(word)[0])
      .join("")
      .toUpperCase();
  } else avatar.innerHTML = icon("user");

  const person = document.querySelector("#person");
  person.textContent = card.name || "Nama Anda";
  person.classList.toggle("long", (card.name?.length || 0) > 24);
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
function updateActions(card, photo) {
  const fields = form.elements;
  fields.namedItem("name").setCustomValidity(card.name ? "" : "Masukkan nama penuh.");
  fields.phone.setCustomValidity(
    card.phone || card.mobile || card.email
      ? ""
      : "Masukkan nombor telefon pejabat, telefon peribadi atau e-mel.",
  );
  fields.email.setCustomValidity(
    fields.email.validity.typeMismatch ? "Masukkan alamat e-mel yang sah." : "",
  );
  const valid = sharedCard || (hasRequiredDetails(card) && form.checkValidity());
  clearTimeout(qrTimer);
  qrCanvas.hidden = downloadQr.hidden = true;
  const blocked = processing || (!sharedCard && sourcePhoto && !photo);
  const ready = valid && !blocked;
  toggle.disabled = Boolean(blocked);
  form.querySelector('[type="submit"]').disabled = processing;
  document.querySelector("#change-photo").disabled = processing;
  saveContact.setAttribute("aria-disabled", String(!ready));
  saveContact.tabIndex = ready ? 0 : -1;
  setContactDownload(ready ? card : null, sharedCard ? photo : sourcePhoto);
  shareLink.value = ready ? cardUrl(photo ? { ...card, photo: photo.value } : card).href : "";
  formStatus.textContent = "";
  const bytes = urlBytes(shareLink.value);
  document.querySelector("#url-size").textContent = bytes ? bytes + " bait" : "–";
  if (!ready) {
    setSharePanelOpen(false);
    qrState.textContent = processing
      ? "Memproses…"
      : blocked
        ? "Gambar tidak muat"
        : "Lengkapkan maklumat";
    return;
  }
  if (bytes > QR_LIMIT) {
    qrState.textContent = "URL terlalu panjang";
    formStatus.textContent =
      "Maklumat melebihi had QR. Pendekkan maklumat atau kongsi pautan.";
  } else qrState.textContent = "Menjana…";
  // Wait for typing to pause before drawing a dense QR code.
  if (!sharedCard || !share.hidden) qrTimer = setTimeout(drawQr, 300);
}

let renderId = 0;

async function editorPhoto(card, id) {
  let photo;
  noPhotoButton.hidden = true;
  if (sourcePhoto && !processing) {
    try {
      photo = await fitPhoto(sourcePhoto, card);
      if (id !== renderId) return;
      photoMessage.textContent = sourcePhoto.jpeg
        ? ""
        : "Kenalan akan disimpan tanpa gambar kerana JPEG tidak disokong.";
    } catch (error) {
      if (id !== renderId) return;
      photoMessage.textContent = error.message;
      noPhotoButton.hidden = false;
    }
  }
  const thumbnail = document.querySelector("#thumbnail");
  thumbnail.hidden = !sourcePhoto;
  document.querySelector("#remove-photo").hidden = !sourcePhoto;
  document.querySelector("#change-photo").textContent = sourcePhoto
    ? "Tukar Gambar"
    : "Pilih Gambar";
  if (sourcePhoto) thumbnail.src = sourcePhoto.src;
  else thumbnail.removeAttribute("src");
  document.querySelector("#original-size").textContent = sourcePhoto
    ? sourcePhoto.original + " bait"
    : "–";
  document.querySelector("#compressed-size").textContent = photo ? photo.bytes + " bait" : "–";
  document.querySelector("#resolution").textContent = photo
    ? photo.size + " × " + photo.size
    : "–";
  const received = document.querySelector("#received-photo");
  received.hidden = !photo;
  if (photo) received.src = photo.src;
  else received.removeAttribute("src");
  document.querySelector("#quality").textContent = photo ? photo.quality + " / 100" : "–";
  return photo;
}

async function render() {
  const id = ++renderId;
  const card = sharedCard || readCard(new FormData(form));
  if (!card) {
    formStatus.textContent = "Maklumat terlalu panjang.";
    setContactDownload(null);
    setSharePanelOpen(false);
    shareLink.value = "";
    return;
  }
  renderPreview(card, sharedCard ? sharedPhoto : sourcePhoto);
  if (!sharedCard && sourcePhoto && !processing) {
    // Never offer a stale link while comparing the latest photo candidates.
    clearTimeout(qrTimer);
    shareLink.value = "";
    qrCanvas.hidden = downloadQr.hidden = true;
    saveContact.removeAttribute("href");
    qrState.textContent = "Memproses…";
  }
  const photo = sharedCard ? sharedPhoto : await editorPhoto(card, id);
  if (id === renderId) updateActions(card, photo);
}

// Ignore old decoding results if another file or card was selected meanwhile.
async function loadCard() {
  const id = ++requestId;
  const params = linkParams(location.hash.slice(1));
  const card = readCard(params);
  sharedCard = hasRequiredDetails(card) ? card : null;
  sharedPhoto = null;
  processing = false;
  document.body.classList.toggle("shared", !!sharedCard);
  document.title = sharedCard ? card.name + " | vCard" : "Bina kad digital | vCard";
  setSharePanelOpen(false);
  if (sharedCard && params.has("photo")) {
    processing = true;
    render();
    try {
      if (params.getAll("photo").length !== 1) throw Error();
      const photo = await restorePhoto(params.get("photo"));
      if (id !== requestId) return;
      sharedPhoto = photo;
    } catch {
      // Invalid photos never prevent access to the contact.
    }
    if (id !== requestId) return;
    processing = false;
  }
  render();
  if (params.has("name") && !card)
    formStatus.textContent = "Maklumat dalam pautan terlalu panjang.";
}

photoInput.addEventListener("change", async () => {
  const file = photoInput.files[0];
  if (!file) return;
  const id = ++requestId;
  photoInput.value = "";
  processing = true;
  photoMessage.textContent = "Memproses gambar…";
  render();
  try {
    const prepared = await preparePhoto(file);
    if (id !== requestId) return;
    sourcePhoto = prepared;
  } catch (error) {
    if (id !== requestId) return;
    sourcePhoto = null;
    photoMessage.textContent = error.message;
  }
  processing = false;
  render();
});

async function removePhoto() {
  requestId++;
  processing = false;
  sourcePhoto = null;
  photoMessage.textContent = "";
  await render();
}

document.querySelector("#change-photo").onclick = () => photoInput.click();
document.querySelector("#remove-photo").onclick = removePhoto;
noPhotoButton.onclick = async () => {
  if (!form.reportValidity()) return;
  await removePhoto();
  openShare();
};

function openShare() {
  if (!sharedCard && !form.reportValidity()) return;
  if (!shareLink.value) {
    if (!sharedCard) photoMessage.scrollIntoView({ block: "center" });
    return;
  }
  setSharePanelOpen(true);
  drawQr();
  if (location.protocol === "file:")
    shareStatus.textContent = "Gunakan GitHub Pages untuk berkongsi pautan ini.";
  share.scrollIntoView({ block: "nearest" });
}

// Update the preview as the user types.
form.addEventListener("input", render);
form.addEventListener("reset", () => {
  setTimeout(removePhoto,0);
});
form.addEventListener("submit", (event) => {
  event.preventDefault();
  openShare();
});
toggle.addEventListener("click", () =>
  share.hidden ? openShare() : setSharePanelOpen(false),
);
saveContact.addEventListener("click", () => {
  if (!saveContact.href) return;
  if (!sharedCard) form.reportValidity();
});
saveContact.addEventListener("keydown", (event) => {
  if (!saveContact.href && event.key === "Enter") form.reportValidity();
});

document.getElementById("copy-link").addEventListener("click", async () => {
  try {
    if (!shareLink.value) return;
    await navigator.clipboard.writeText(shareLink.value);
    shareStatus.textContent = "Pautan telah disalin.";
  } catch {
    shareLink.select();
    shareStatus.textContent = "Salin pautan daripada ruangan di atas.";
  }
});

loadCard();
window.addEventListener("hashchange", loadCard);
