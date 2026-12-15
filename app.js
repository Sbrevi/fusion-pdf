// ---------- Constantes ----------
const MAX_SIZE_WARN = 50 * 1024 * 1024; // Seuil d'avertissement : 50 Mo
// ---------- Éléments du DOM ----------
const dropzone = document.getElementById('dropzone');
const fileInput = document.getElementById('fileInput');
const pickBtn = document.getElementById('pickBtn');
const fileList = document.getElementById('fileList');
const emptyState = document.getElementById('emptyState');
const summary = document.getElementById('summary');
const clearBtn = document.getElementById('clearBtn');
const mergeBtn = document.getElementById('mergeBtn');
const progressWrap = document.getElementById('progressWrap');
const progressBar = document.getElementById('progressBar');
const progressText = document.getElementById('progressText');
const messages = document.getElementById('messages');
// ---------- État de l'application ----------
// Chaque entrée : { id, file, name, size, pages, error, warning }
let files = [];
let nextId = 1;
let busy = false; // vrai pendant l'analyse ou la fusion
// ---------- Utilitaires ----------
// Convertit une taille en octets vers un format lisible
function formatSize(bytes) {
  if (bytes < 1024) return bytes + ' o';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' Ko';
  return (bytes / (1024 * 1024)).toFixed(2) + ' Mo';
}
// Échappe le texte avant insertion en HTML (protection contre les noms de fichiers piégés)
function escapeHtml(str) {
  return str.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
// Affiche un message temporaire (disparaît après 6 secondes)
function showMessage(text, type = 'error') {
  const div = document.createElement('div');
  div.className = 'msg ' + type;
  div.textContent = text;
  messages.appendChild(div);
  setTimeout(() => div.remove(), 6000);
}
// Vérifie que le fichier est bien un PDF (type MIME ou extension)
function isPdf(file) {
  return file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
}
// ---------- Analyse et ajout de fichiers ----------
// Lit un fichier et compte ses pages. Renvoie une entrée avec une erreur si le fichier est refusé.
async function analyseFile(file) {
  const entry = {
    id: nextId++,
    file,
    name: file.name,
    size: file.size,
    pages: null,
    error: null,
    warning: null
  };
  if (!isPdf(file)) {
    entry.error = "Ce fichier n'est pas un PDF.";
    return entry;
  }
  if (file.size > MAX_SIZE_WARN) {
    entry.warning = 'Fichier volumineux (plus de 50 Mo) : la fusion peut être lente.';
  }
  try {
    const bytes = await file.arrayBuffer();
    // Sans option particulière, pdf-lib refuse les PDF chiffrés : on le détecte ici
    const doc = await PDFLib.PDFDocument.load(bytes);
    entry.pages = doc.getPageCount();
  } catch (err) {
    const msg = String((err && err.message) || err);
    if (/encrypt/i.test(msg)) {
      entry.error = "PDF protégé par mot de passe : déverrouillez-le avant de l'ajouter.";
    } else {
      entry.error = 'Fichier PDF invalide ou endommagé.';
    }
  }
  return entry;
}
// Ajoute une liste de fichiers (issue du sélecteur ou du glisser-déposer)
async function addFiles(fileListLike) {
  const selected = Array.from(fileListLike);
  if (selected.length === 0) return;
  // On ignore les doublons (même nom, taille et date de modification)
  const newFiles = selected.filter(f => !files.some(e =>
    e.name === f.name && e.size === f.size && e.file.lastModified === f.lastModified
  ));
  if (newFiles.length < selected.length) {
    showMessage('Certains fichiers étaient déjà dans la liste et ont été ignorés.', 'warning');
  }
  setBusy(true, 'Analyse des fichiers…');
  for (const f of newFiles) {
    const entry = await analyseFile(f);
    files.push(entry);
    if (entry.error) showMessage(`${f.name} : ${entry.error}`, 'error');
    if (entry.warning) showMessage(`${f.name} : ${entry.warning}`, 'warning');
    render();
  }
  setBusy(false);
}
// ---------- Affichage ----------
// Reconstruit la liste à partir de l'état "files"
function render() {
  fileList.innerHTML = '';
  files.forEach((entry, index) => {
    const li = document.createElement('li');
    li.draggable = true;
    li.dataset.index = index;
    const pagesTxt = entry.pages !== null ? `${entry.pages} page(s)` : 'pages inconnues';
    let subClass = 'sub';
    let subTxt = `${formatSize(entry.size)} · ${pagesTxt}`;
    if (entry.error) {
      subClass += ' err';
      subTxt = entry.error;
    } else if (entry.warning) {
      subClass += ' warn';
      subTxt += ' · ' + entry.warning;
    }
    li.innerHTML = `
      <span class="handle" title="Glisser pour réordonner">⋮⋮</span>
      <div class="meta">
        <div class="name" title="${escapeHtml(entry.name)}">${index + 1}. ${escapeHtml(entry.name)}</div>
        <div class="${subClass}">${escapeHtml(subTxt)}</div>
      </div>
      <div class="actions">
        <button type="button" class="btn-icon" data-action="up" title="Monter" ${index === 0 ? 'disabled' : ''}>↑</button>
        <button type="button" class="btn-icon" data-action="down" title="Descendre" ${index === files.length - 1 ? 'disabled' : ''}>↓</button>
        <button type="button" class="btn-icon btn-danger" data-action="remove" title="Supprimer">✕</button>
      </div>`;
    fileList.appendChild(li);
  });
  emptyState.classList.toggle('hidden', files.length > 0);
  const validCount = files.filter(f => !f.error).length;
  summary.textContent = files.length === 0
    ? 'Aucun fichier'
    : `${files.length} fichier(s) · ${validCount} valide(s)`;
  clearBtn.disabled = busy || files.length === 0;
  updateMergeButton();
}
// Le bouton Fusionner n'est actif que s'il y a au moins 2 PDF valides et qu'aucun traitement n'est en cours
function updateMergeButton() {
  const validCount = files.filter(f => !f.error).length;
  mergeBtn.disabled = busy || validCount < 2;
}
// Active ou désactive l'interface pendant un traitement, et affiche la progression
function setBusy(isBusy, label = '') {
  busy = isBusy;
  pickBtn.disabled = isBusy;
  if (isBusy) {
    progressWrap.classList.remove('hidden');
    progressText.classList.remove('hidden');
    progressText.textContent = label;
    progressBar.style.width = '0%';
    mergeBtn.disabled = true;
    clearBtn.disabled = true;
  } else {
    progressWrap.classList.add('hidden');
    progressText.classList.add('hidden');
    render();
  }
}
// ---------- Actions sur la liste : monter, descendre, supprimer ----------
fileList.addEventListener('click', e => {
  const btn = e.target.closest('button[data-action]');
  if (!btn || busy) return;
  const index = Number(btn.closest('li').dataset.index);
  const action = btn.dataset.action;
  if (action === 'remove') {
    files.splice(index, 1);
  } else if (action === 'up' && index > 0) {
    [files[index - 1], files[index]] = [files[index], files[index - 1]];
  } else if (action === 'down' && index < files.length - 1) {
    [files[index + 1], files[index]] = [files[index], files[index + 1]];
  }
  render();
});
// ---------- Réorganisation par glisser-déposer dans la liste ----------
let dragIndex = null; // index de l'élément en cours de déplacement
fileList.addEventListener('dragstart', e => {
  const li = e.target.closest('li');
  if (!li || busy) return;
  dragIndex = Number(li.dataset.index);
  li.classList.add('dragging');
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', 'reorder'); // requis par certains navigateurs
});
fileList.addEventListener('dragover', e => {
  if (dragIndex === null) return;
  e.preventDefault();
  const li = e.target.closest('li');
  document.querySelectorAll('#fileList li').forEach(x => x.classList.remove('drop-target'));
  if (li) li.classList.add('drop-target');
});
fileList.addEventListener('drop', e => {
  if (dragIndex === null) return;
  e.preventDefault();
  const li = e.target.closest('li');
  if (li) {
    const targetIndex = Number(li.dataset.index);
    const [moved] = files.splice(dragIndex, 1);
    files.splice(targetIndex, 0, moved);
  }
  dragIndex = null;
  render();
});
fileList.addEventListener('dragend', () => {
  dragIndex = null;
  render();
});
// ---------- Zone de dépôt et sélection de fichiers ----------
pickBtn.addEventListener('click', () => fileInput.click());
// Clic n'importe où dans la zone (sauf sur le bouton, déjà géré)
dropzone.addEventListener('click', e => {
  if (e.target !== pickBtn) fileInput.click();
});
// Accessibilité : ouverture au clavier (Entrée ou Espace)
dropzone.addEventListener('keydown', e => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    fileInput.click();
  }
});
fileInput.addEventListener('change', () => {
  addFiles(fileInput.files);
  fileInput.value = ''; // permet de re-sélectionner le même fichier ensuite
});
dropzone.addEventListener('dragover', e => {
  if (dragIndex !== null) return; // ignore le déplacement interne de la liste
  e.preventDefault();
  dropzone.classList.add('over');
});
dropzone.addEventListener('dragleave', () => dropzone.classList.remove('over'));
dropzone.addEventListener('drop', e => {
  if (dragIndex !== null) return;
  e.preventDefault();
  dropzone.classList.remove('over');
  addFiles(e.dataTransfer.files);
});
// Empêche le navigateur d'ouvrir un PDF déposé en dehors de la zone
window.addEventListener('dragover', e => e.preventDefault());
window.addEventListener('drop', e => e.preventDefault());
// ---------- Tout effacer ----------
clearBtn.addEventListener('click', () => {
  if (files.length === 0 || busy) return;
  if (!confirm('Supprimer tous les fichiers de la liste ?')) return;
  files = [];
  render();
});
// ---------- Fusion ----------
mergeBtn.addEventListener('click', mergeFiles);
async function mergeFiles() {
  // On ne fusionne que les fichiers valides, dans l'ordre affiché
  const valid = files.filter(f => !f.error);
  if (valid.length < 2) return;
  setBusy(true, 'Préparation de la fusion…');
  try {
    const merged = await PDFLib.PDFDocument.create();
    for (let i = 0; i < valid.length; i++) {
      const entry = valid[i];
      progressText.textContent = `Ajout de ${entry.name} (${i + 1}/${valid.length})`;
      progressBar.style.width = (i / valid.length * 100) + '%';
      await new Promise(r => setTimeout(r, 0)); // laisse le navigateur rafraîchir l'affichage
      const bytes = await entry.file.arrayBuffer();
      const src = await PDFLib.PDFDocument.load(bytes);
      const pages = await merged.copyPages(src, src.getPageIndices());
      pages.forEach(p => merged.addPage(p));
    }
    progressBar.style.width = '100%';
    progressText.textContent = 'Génération du fichier…';
    await new Promise(r => setTimeout(r, 0));
    const pdfBytes = await merged.save();
    downloadBlob(new Blob([pdfBytes], { type: 'application/pdf' }), 'fusion.pdf');
    showMessage(`Fusion terminée : ${merged.getPageCount()} pages.`, 'success');
  } catch (err) {
    console.error(err);
    showMessage('Une erreur est survenue pendant la fusion. Vérifiez vos fichiers et réessayez.', 'error');
  } finally {
    setBusy(false);
  }
}
// Déclenche le téléchargement d'un fichier généré dans le navigateur
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
// ---------- Initialisation ----------
render();
