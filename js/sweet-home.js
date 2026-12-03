import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import { getAnalytics } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-analytics.js";
import {
  getFirestore,
  collection,
  addDoc,
  onSnapshot,
  deleteDoc,
  doc,
  updateDoc,
  serverTimestamp,
  writeBatch,
  query,
  orderBy
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";

// Firebase Configuration — Krishna Research
const firebaseConfig = {
  apiKey: "AIzaSyB5qe9oL2pvVVYwg2cMFxFkMJHGuw-befA",
  authDomain: "krishna-research.firebaseapp.com",
  projectId: "krishna-research",
  storageBucket: "krishna-research.firebasestorage.app",
  messagingSenderId: "352672643899",
  appId: "1:352672643899:web:a0ebda234a859497c6d51e",
  measurementId: "G-5QRK7G3JNX"
};

const app = initializeApp(firebaseConfig);
try {
  getAnalytics(app);
} catch (err) {
  console.warn("Analytics skipped in local environment:", err);
}

const db = getFirestore(app);
const LINKS_COLLECTION = "sweet_green_home_links";

// Application State
const state = {
  baseItems: [],
  cloudItems: [],
  localUserItems: JSON.parse(localStorage.getItem("sgh_user_links") || "[]"),
  mergedItems: [],
  activeCategory: "all",
  activeTag: "all",
  searchQuery: "",
  favoritesOnly: false,
  visibleLimit: 36,
  pageStep: 36,
  localFavorites: new Set(JSON.parse(localStorage.getItem("sgh_favorites") || "[]")),
  editingItem: null,
  // Track deleted URLs to prevent re-merge
  deletedUrls: new Set(JSON.parse(localStorage.getItem("sgh_deleted_urls") || "[]")),
  // Track validated YouTube URLs
  validatedYouTube: new Map(JSON.parse(localStorage.getItem("sgh_yt_validated") || "[]")),
  // Track Instagram titles fetched
  instagramTitles: new Map(JSON.parse(localStorage.getItem("sgh_ig_titles") || "[]"))
};

// DOM References
const cardsGrid = document.getElementById("cardsGrid");
const loadMoreBtn = document.getElementById("loadMoreBtn");
const resultsSummary = document.getElementById("resultsSummary");
const searchInput = document.getElementById("searchInput");
const tagFilter = document.getElementById("tagFilter");
const favoritesOnlyToggle = document.getElementById("favoritesOnlyToggle");
const syncStatus = document.getElementById("syncStatus");
const syncText = document.getElementById("syncText");

// Modal DOM
const addLinkModal = document.getElementById("addLinkModal");
const modalHeading = document.getElementById("modalHeading");
const openAddModalBtn = document.getElementById("openAddModalBtn");
const closeModalBtn = document.getElementById("closeModalBtn");
const cancelModalBtn = document.getElementById("cancelModalBtn");
const addLinkForm = document.getElementById("addLinkForm");
const linkUrlInput = document.getElementById("linkUrl");
const linkCategorySelect = document.getElementById("linkCategory");
const linkTagInput = document.getElementById("linkTag");
const linkTitleInput = document.getElementById("linkTitle");
const linkNotesInput = document.getElementById("linkNotes");
const detectedBadge = document.getElementById("detectedBadge");
const saveLinkBtn = document.getElementById("saveLinkBtn");
const seedFirebaseBtn = document.getElementById("seedFirebaseBtn");

// Utility: Toast Notification
function showToast(message) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => toast.classList.remove("show"), 3200);
}

// Utility: Safe HTML Escaping
function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Utility: Extract YouTube ID
function extractYouTubeId(url) {
  if (!url) return null;
  const match = url.match(/(?:shorts\/|youtu\.be\/|v=|embed\/)([A-Za-z0-9_-]{11})/);
  return match ? match[1] : null;
}

// Utility: Extract Instagram Shortcode & Type
function extractInstagramInfo(url) {
  if (!url) return { type: "Instagram", shortcode: null };
  const match = url.match(/instagram\.com\/(p|reel|tv)\/([A-Za-z0-9_-]+)/);
  if (!match) return { type: "Instagram", shortcode: null };
  const map = { p: "Post", reel: "Reel", tv: "IGTV" };
  return { type: map[match[1]] || "Post", shortcode: match[2] };
}

// Auto-classify URL -> platform key used by filters
function classifyUrl(url) {
  const lower = (url || "").toLowerCase();
  if (lower.includes("youtube.com") || lower.includes("youtu.be")) return "youtube";
  if (lower.includes("instagram.com")) return "instagram";
  return "others";
}

// Extract clean hostname
function getHostLabel(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "").replace(/^m\./, "");
  } catch {
    return "Web Link";
  }
}

// Persist deleted URLs to localStorage
function persistDeletedUrls() {
  localStorage.setItem("sgh_deleted_urls", JSON.stringify(Array.from(state.deletedUrls)));
}

// Persist validated YouTube cache
function persistValidatedYouTube() {
  localStorage.setItem("sgh_yt_validated", JSON.stringify(Array.from(state.validatedYouTube.entries())));
}

// Persist Instagram titles cache
function persistInstagramTitles() {
  localStorage.setItem("sgh_ig_titles", JSON.stringify(Array.from(state.instagramTitles.entries())));
}

// Normalize any raw item (JSON or Firestore) into a consistent shape
function normalizeItem(raw, isCloud = false) {
  const url = (raw.url || "").trim();
  const platform = (raw.platform || raw.category || classifyUrl(url) || "others").toLowerCase();
  const category =
    platform === "youtube" || platform === "instagram" || platform === "others"
      ? platform
      : classifyUrl(url);

  const videoId = raw.videoId || extractYouTubeId(url);
  let thumbnail = raw.thumbnail || null;

  if (category === "youtube" && videoId) {
    thumbnail = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  }

  let tag = raw.tag || null;
  if (!tag && Array.isArray(raw.tags) && raw.tags.length) {
    tag = raw.tags[0];
  }
  if (!tag && raw.category && raw.category !== "Uncategorized") {
    tag = raw.category;
  }
  if (!tag) {
    if (category === "youtube") {
      tag = url.includes("/shorts/") ? "Shorts" : "Video";
    } else if (category === "instagram") {
      tag = extractInstagramInfo(url).type;
    } else {
      tag = raw.brand || getHostLabel(url) || "Inspiration";
    }
  }

  let title = (raw.title || "").trim();
  
  // Use cached Instagram title if available
  if (category === "instagram" && state.instagramTitles.has(url)) {
    title = state.instagramTitles.get(url);
  } else if (!title || title.startsWith("YouTube video ") || title.startsWith("Instagram ")) {
    if (category === "youtube" && videoId) {
      title = `YouTube ${url.includes("/shorts/") ? "Short" : "Video"}`;
    } else if (category === "instagram") {
      const info = extractInstagramInfo(url);
      title = `Instagram ${info.type}`;
    } else if (raw.brand) {
      title = raw.brand;
    } else {
      title = getHostLabel(url);
    }
  }

  return {
    id: raw.id || raw.firestoreId || crypto.randomUUID(),
    firestoreId: isCloud ? (raw.firestoreId || raw.id) : null,
    category,
    platform: category,
    title,
    url,
    tag,
    notes: raw.notes || "",
    source:
      raw.brand ||
      raw.source ||
      (category === "youtube" ? "YouTube" : category === "instagram" ? "Instagram" : getHostLabel(url)),
    videoId,
    thumbnail,
    favorite: Boolean(raw.favorite || raw.shortlisted),
    isCloud,
    tags: Array.isArray(raw.tags) ? raw.tags : [],
    addedAt: raw.addedAt || null
  };
}

// Load Static JSON Seed
async function loadBaseJson() {
  try {
    const response = await fetch("../json/sweet-home.json");
    if (!response.ok) throw new Error("Failed to load sweet-home.json");
    const data = await response.json();
    state.baseItems = data.map((item) => normalizeItem(item, false));
  } catch (error) {
    console.error("JSON load error:", error);
    showToast("Could not load local JSON. Showing cloud links.");
  }
}

// Subscribe to Firebase Firestore Real-Time Updates
function subscribeToFirestore() {
  const linksRef = collection(db, LINKS_COLLECTION);
  const q = query(linksRef, orderBy("createdAt", "desc"));

  onSnapshot(
    q,
    (snapshot) => {
      syncStatus.classList.remove("offline");
      syncStatus.classList.add("connected");
      syncText.textContent = `Cloud Synced (${snapshot.size})`;

      state.cloudItems = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        return normalizeItem(
          {
            ...d,
            id: docSnap.id,
            firestoreId: docSnap.id
          },
          true
        );
      });

      mergeAndRefresh();
    },
    (error) => {
      console.error("Firestore listener error:", error);
      syncStatus.classList.remove("connected");
      syncStatus.classList.add("offline");
      syncText.textContent = "Local Mode (JSON only)";
      mergeAndRefresh();
    }
  );
}

// Merge Cloud + Local + JSON Items (Deduplicating by URL, excluding deleted)
function mergeAndRefresh() {
  const cloudUrlSet = new Set(state.cloudItems.map((item) => item.url.trim().toLowerCase()));
  const localUserUrlSet = new Set(state.localUserItems.map((item) => item.url.trim().toLowerCase()));

  const remainingBase = state.baseItems.filter(
    (item) => {
      const urlKey = item.url.trim().toLowerCase();
      return !cloudUrlSet.has(urlKey) &&
             !localUserUrlSet.has(urlKey) &&
             !state.deletedUrls.has(urlKey);
    }
  );

  const remainingUser = state.localUserItems.filter(
    (item) => {
      const urlKey = item.url.trim().toLowerCase();
      return !cloudUrlSet.has(urlKey) && !state.deletedUrls.has(urlKey);
    }
  );

  state.mergedItems = [...state.cloudItems, ...remainingUser, ...remainingBase];
  updateCounters();
  populateTagDropdown();
  renderCards(true);
}

// Animate Numeric Counters with GSAP
function animateCounter(el, target) {
  if (!el) return;
  const current = parseInt(el.textContent, 10) || 0;
  if (current === target) return;
  const obj = { val: current };
  if (typeof gsap !== "undefined") {
    gsap.to(obj, {
      val: target,
      duration: 0.7,
      ease: "power2.out",
      onUpdate: () => {
        el.textContent = Math.round(obj.val);
      }
    });
  } else {
    el.textContent = String(target);
  }
}

function updateCounters() {
  const total = state.mergedItems.length;
  const yt = state.mergedItems.filter((i) => i.category === "youtube").length;
  const ig = state.mergedItems.filter((i) => i.category === "instagram").length;
  const ot = state.mergedItems.filter((i) => i.category === "others").length;

  animateCounter(document.getElementById("countAll"), total);
  animateCounter(document.getElementById("countYoutube"), yt);
  animateCounter(document.getElementById("countInstagram"), ig);
  animateCounter(document.getElementById("countOthers"), ot);

  document.getElementById("tabBadgeAll").textContent = total;
  document.getElementById("tabBadgeYoutube").textContent = yt;
  document.getElementById("tabBadgeInstagram").textContent = ig;
  document.getElementById("tabBadgeOthers").textContent = ot;
}

function populateTagDropdown() {
  const currentVal = tagFilter.value;
  const tags = new Set();
  state.mergedItems.forEach((item) => {
    if (item.tag) tags.add(item.tag);
    if (Array.isArray(item.tags)) item.tags.forEach((t) => tags.add(t));
  });

  const sortedTags = Array.from(tags)
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));

  tagFilter.innerHTML = `<option value="all">All Tags (${sortedTags.length})</option>`;
  sortedTags.forEach((tag) => {
    const opt = document.createElement("option");
    opt.value = tag;
    opt.textContent = tag;
    tagFilter.appendChild(opt);
  });

  if (sortedTags.includes(currentVal)) {
    tagFilter.value = currentVal;
  } else {
    tagFilter.value = "all";
    state.activeTag = "all";
  }
}

function getFilteredItems() {
  const q = state.searchQuery.trim().toLowerCase();

  return state.mergedItems.filter((item) => {
    if (state.activeCategory !== "all" && item.category !== state.activeCategory) {
      return false;
    }
    if (state.activeTag !== "all") {
      const hasTag =
        item.tag === state.activeTag ||
        (Array.isArray(item.tags) && item.tags.includes(state.activeTag));
      if (!hasTag) return false;
    }
    const isFav = item.isCloud ? item.favorite : state.localFavorites.has(item.id);
    if (state.favoritesOnly && !isFav) {
      return false;
    }
    if (q) {
      const haystack = `${item.title} ${item.tag} ${item.source} ${item.url} ${item.notes || ""} ${(item.tags || []).join(" ")}`.toLowerCase();
      return haystack.includes(q);
    }
    return true;
  });
}

function createCardElement(item) {
  const isFav = item.isCloud ? item.favorite : state.localFavorites.has(item.id);
  const article = document.createElement("article");
  article.className = "link-card";
  article.dataset.category = item.category;
  article.dataset.itemId = item.id;

  // Determine thumbnail URL and placeholder type
  let thumbUrl = null;
  let placeholderType = "ot"; // "yt" | "ig" | "ot"
  let placeholderLabel = item.source || "Store / Reference";

  if (item.category === "youtube" && (item.videoId || item.thumbnail)) {
    thumbUrl = item.thumbnail || (item.videoId ? `https://i.ytimg.com/vi/${item.videoId}/hqdefault.jpg` : null);
    placeholderType = "yt";
    placeholderLabel = "YouTube";
  } else if (item.category === "instagram") {
    const info = extractInstagramInfo(item.url);
    const igThumb = item.thumbnail && !item.thumbnail.includes("media/?size")
      ? item.thumbnail
      : null;
    if (igThumb) {
      thumbUrl = igThumb;
    }
    placeholderType = "ig";
    placeholderLabel = `Instagram ${info.type}`;
  }

  // Render initial placeholder (no 404 in console)
  const placeholderSvg = {
    yt: `<svg width="36" height="36" viewBox="0 0 24 24" fill="currentColor"><path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.5 12 3.5 12 3.5s-7.5 0-9.4.6A3 3 0 0 0 .5 6.2 31.5 31.5 0 0 0 0 12a31.5 31.5 0 0 0 .5 5.8 3 3 0 0 0 2.1-2.1c1.9.6 9.4.6 9.4.6s7.5 0 9.4-.6a3 3 0 0 0 2.1-2.1A31.5 31.5 0 0 0 24 12a31.5 31.5 0 0 0-.5-5.8zM9.8 15.5v-7l6.2 3.5-6.2 3.5z"/></svg>`,
    ig: `<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="2" y="2" width="20" height="20" rx="5" ry="5"></rect><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"></path><line x1="17.5" y1="6.5" x2="17.51" y2="6.5"></line></svg>`,
    ot: `<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path><polyline points="9 22 9 12 15 12 15 22"></polyline></svg>`
  }[placeholderType];

  const mediaPlaceholder = `
    <div class="media-placeholder ${placeholderType}-fallback" data-thumb="${thumbUrl ? escapeHtml(thumbUrl) : ''}">
      ${placeholderSvg}
      <span>${escapeHtml(placeholderLabel)}</span>
    </div>
    ${item.category === "youtube" ? `<div class="play-badge" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg></div>` : ""}
  `;

  let mediaHtml = mediaPlaceholder;

  const categoryLabel =
    item.category === "youtube" ? "YouTube" : item.category === "instagram" ? "Instagram" : "Others";

  article.innerHTML = `
    <div class="card-media">
      ${mediaHtml}
      <span class="category-pill ${item.category}">${categoryLabel}</span>
      ${item.isCloud ? `<span class="cloud-chip">Cloud</span>` : ""}
      <button class="star-btn ${isFav ? "active" : ""}" data-action="star" title="Shortlist idea" aria-label="Toggle shortlist" type="button">
        ${isFav ? "★" : "☆"}
      </button>
    </div>

    <div class="card-body">
      <div class="card-meta-row">
        <span class="tag-chip">${escapeHtml(item.tag || "General")}</span>
        <span class="source-label">${escapeHtml(item.source || "")}</span>
      </div>

      <h3 class="card-title" title="${escapeHtml(item.title)}">${escapeHtml(item.title)}</h3>
      ${item.notes ? `<p class="card-notes">${escapeHtml(item.notes)}</p>` : ""}
      <p class="card-url" title="${escapeHtml(item.url)}">${escapeHtml(item.url)}</p>

      <div class="card-footer">
        <a href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer" class="visit-link">
          <span>Open Link</span>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
            <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path>
            <polyline points="15 3 21 3 21 9"></polyline>
            <line x1="10" y1="14" x2="21" y2="3"></line>
          </svg>
        </a>

        <div class="card-actions">
          <button class="mini-btn" data-action="copy" title="Copy URL" type="button">Copy</button>
          <button class="mini-btn" data-action="edit" title="Edit Entry" type="button">Edit</button>
          ${item.isCloud ? `<button class="mini-btn delete" data-action="delete" title="Delete from cloud" type="button">Delete</button>` : ""}
        </div>
      </div>
    </div>
  `;

  article.querySelector('[data-action="copy"]').addEventListener("click", (e) => {
    e.preventDefault();
    navigator.clipboard.writeText(item.url).then(() => {
      showToast("Link copied to clipboard");
    }).catch(() => showToast("Could not copy"));
  });

  article.querySelector('[data-action="edit"]').addEventListener("click", (e) => {
    e.preventDefault();
    openEditModal(item);
  });

  // Star/Favorite button - update only this card, don't re-render all
  article.querySelector('[data-action="star"]').addEventListener("click", async (e) => {
    e.preventDefault();
    const starBtn = article.querySelector('[data-action="star"]');
    
    if (item.isCloud && item.firestoreId) {
      try {
        const newFav = !item.favorite;
        await updateDoc(doc(db, LINKS_COLLECTION, item.firestoreId), {
          favorite: newFav
        });
        // Optimistic update - just toggle the button
        starBtn.classList.toggle("active", newFav);
        starBtn.textContent = newFav ? "★" : "☆";
        starBtn.setAttribute("aria-label", newFav ? "Remove from shortlist" : "Add to shortlist");
      } catch (err) {
        console.error(err);
        showToast("Could not update shortlist");
      }
    } else {
      if (state.localFavorites.has(item.id)) {
        state.localFavorites.delete(item.id);
        starBtn.classList.remove("active");
        starBtn.textContent = "☆";
        starBtn.setAttribute("aria-label", "Add to shortlist");
      } else {
        state.localFavorites.add(item.id);
        starBtn.classList.add("active");
        starBtn.textContent = "★";
        starBtn.setAttribute("aria-label", "Remove from shortlist");
      }
      localStorage.setItem("sgh_favorites", JSON.stringify(Array.from(state.localFavorites)));
    }
  });

  const delBtn = article.querySelector('[data-action="delete"]');
  if (delBtn) {
    delBtn.addEventListener("click", async (e) => {
      e.preventDefault();
      if (confirm(`Remove "${item.title}" from Sweet Green Home cloud?`)) {
        try {
          await deleteDoc(doc(db, LINKS_COLLECTION, item.firestoreId));
          // Add to deleted URLs to prevent re-merge from local/base
          const urlKey = item.url.trim().toLowerCase();
          state.deletedUrls.add(urlKey);
          persistDeletedUrls();
          // Also remove from local user items if present
          state.localUserItems = state.localUserItems.filter(i => i.url.trim().toLowerCase() !== urlKey);
          localStorage.setItem("sgh_user_links", JSON.stringify(state.localUserItems));
          showToast("Removed from Firebase");
          // The onSnapshot will trigger mergeAndRefresh automatically
        } catch (err) {
          console.error(err);
          showToast("Delete failed");
        }
      }
    });
  }

  return article;
}

// Load thumbnails asynchronously to avoid 404 console noise
function loadThumbnails() {
  const placeholders = cardsGrid.querySelectorAll(".media-placeholder[data-thumb]");
  placeholders.forEach((placeholder) => {
    const thumbUrl = placeholder.dataset.thumb;
    if (!thumbUrl) return;
    
    const img = new Image();
    img.onload = () => {
      // Replace placeholder with loaded image
      const playBadge = placeholder.nextElementSibling;
      placeholder.outerHTML = `
        <img src="${thumbUrl}" alt="" loading="lazy" class="loaded-thumb" />
      `;
      // Re-add play badge if it exists (YouTube)
      if (playBadge && playBadge.classList.contains("play-badge")) {
        const newImg = placeholder.parentElement.querySelector(".loaded-thumb");
        if (newImg) newImg.insertAdjacentElement("afterend", playBadge);
      }
    };
    img.onerror = () => {
      // Keep placeholder (already showing fallback)
      placeholder.removeAttribute("data-thumb");
    };
    img.src = thumbUrl;
  });
}

function renderCards(resetLimit = true) {
  if (resetLimit) {
    state.visibleLimit = state.pageStep;
  }

  const filtered = getFilteredItems();
  const visibleSlice = filtered.slice(0, state.visibleLimit);

  resultsSummary.textContent = `Showing ${visibleSlice.length} of ${filtered.length} curated links`;
  
  // Preserve scroll position
  const scrollTop = window.scrollY || document.documentElement.scrollTop;
  
  cardsGrid.innerHTML = "";

  if (visibleSlice.length === 0) {
    cardsGrid.innerHTML = `
      <div class="empty-state glass-card">
        <div class="empty-icon">🏡</div>
        <h3>No matching links found</h3>
        <p>Try clearing your search or filters, or add a new inspiration link.</p>
      </div>
    `;
    loadMoreBtn.classList.add("hidden");
    return;
  }

  const fragment = document.createDocumentFragment();
  visibleSlice.forEach((item) => fragment.appendChild(createCardElement(item)));
  cardsGrid.appendChild(fragment);

  // Load thumbnails asynchronously (avoids 404 console noise)
  loadThumbnails();

  if (filtered.length > state.visibleLimit) {
    loadMoreBtn.classList.remove("hidden");
    loadMoreBtn.textContent = `Load More (${filtered.length - state.visibleLimit} remaining)`;
  } else {
    loadMoreBtn.classList.add("hidden");
  }

  if (typeof gsap !== "undefined") {
    gsap.fromTo(
      ".link-card",
      { opacity: 0, y: 18, scale: 0.98 },
      {
        opacity: 1,
        y: 0,
        scale: 1,
        duration: 0.4,
        stagger: 0.02,
        ease: "power2.out",
        clearProps: "transform"
      }
    );
  }
  
  // Restore scroll position after render
  if (!resetLimit) {
    window.scrollTo(0, scrollTop);
  }
}

// Modal Open (Add Mode) / Open (Edit Mode) / Close with GSAP
function openModal() {
  state.editingItem = null;
  addLinkForm.reset();
  if (modalHeading) modalHeading.textContent = "Add New Research Link";
  if (saveLinkBtn) saveLinkBtn.textContent = "Save to Sweet Green Home";
  detectedBadge.textContent = "Category auto-detects from URL";

  addLinkModal.classList.remove("hidden");
  if (typeof gsap !== "undefined") {
    gsap.fromTo(
      ".modal-panel",
      { opacity: 0, y: 24, scale: 0.96 },
      { opacity: 1, y: 0, scale: 1, duration: 0.3, ease: "power3.out" }
    );
  }
  linkUrlInput.focus();
}

function openEditModal(item) {
  state.editingItem = item;
  if (modalHeading) modalHeading.textContent = "Edit Research Link";
  if (saveLinkBtn) saveLinkBtn.textContent = "Update Entry";

  linkUrlInput.value = item.url || "";
  linkCategorySelect.value = item.category || classifyUrl(item.url);
  linkTagInput.value = item.tag || "";
  linkTitleInput.value = item.title || "";
  linkNotesInput.value = item.notes || "";
  detectedBadge.textContent = item.isCloud
    ? "Editing Firebase Cloud entry"
    : "Editing entry (will sync to Cloud)";

  addLinkModal.classList.remove("hidden");
  if (typeof gsap !== "undefined") {
    gsap.fromTo(
      ".modal-panel",
      { opacity: 0, y: 24, scale: 0.96 },
      { opacity: 1, y: 0, scale: 1, duration: 0.3, ease: "power3.out" }
    );
  }
  linkTitleInput.focus();
}

function closeModal() {
  const resetModalState = () => {
    addLinkModal.classList.add("hidden");
    addLinkForm.reset();
    state.editingItem = null;
    if (modalHeading) modalHeading.textContent = "Add New Research Link";
    if (saveLinkBtn) saveLinkBtn.textContent = "Save to Sweet Green Home";
    detectedBadge.textContent = "Category auto-detects from URL";
  };

  if (typeof gsap !== "undefined") {
    gsap.to(".modal-panel", {
      opacity: 0,
      y: 16,
      scale: 0.97,
      duration: 0.2,
      ease: "power2.in",
      onComplete: resetModalState
    });
  } else {
    resetModalState();
  }
}

// Fetch YouTube title via oEmbed (no API key needed)
async function fetchYouTubeTitle(url) {
  try {
    const oembed = `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`;
    const res = await fetch(oembed);
    if (!res.ok) return null;
    const data = await res.json();
    return data.title || null;
  } catch {
    return null;
  }
}

// Check if YouTube video is valid (not deleted/private)
async function validateYouTubeVideo(url) {
  const videoId = extractYouTubeId(url);
  if (!videoId) return false;
  
  // Check cache first
  if (state.validatedYouTube.has(url)) {
    return state.validatedYouTube.get(url);
  }
  
  try {
    const oembed = `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`;
    const res = await fetch(oembed);
    const isValid = res.ok;
    state.validatedYouTube.set(url, isValid);
    persistValidatedYouTube();
    return isValid;
  } catch {
    state.validatedYouTube.set(url, false);
    persistValidatedYouTube();
    return false;
  }
}

// Fetch Instagram title using a public API or meta tags
// Note: Instagram doesn't have public oEmbed. We'll try multiple approaches.
async function fetchInstagramTitle(url) {
  // Check cache first
  if (state.instagramTitles.has(url)) {
    return state.instagramTitles.get(url);
  }
  
  const info = extractInstagramInfo(url);
  if (!info.shortcode) return null;
  
  try {
    // Approach 1: Try Instagram oEmbed (works for some public posts)
    const oembedUrl = `https://graph.facebook.com/v18.0/instagram_oembed?url=${encodeURIComponent(url)}&omitscript=true`;
    const res = await fetch(oembedUrl);
    if (res.ok) {
      const data = await res.json();
      if (data.title && data.title !== "Instagram") {
        state.instagramTitles.set(url, data.title);
        persistInstagramTitles();
        return data.title;
      }
    }
  } catch (e) {
    console.debug("Instagram oEmbed failed:", e);
  }
  
  try {
    // Approach 2: Try to fetch via a CORS proxy (limited reliability)
    // Using a public Instagram embed endpoint
    const embedUrl = `https://www.instagram.com/p/${info.shortcode}/embed/`;
    const res = await fetch(`https://r.jina.ai/http://${embedUrl}`);
    if (res.ok) {
      const text = await res.text();
      // Parse title from the response
      const titleMatch = text.match(/<title>([^<]+)<\/title>/i) || 
                         text.match(/"title":"([^"]+)"/) ||
                         text.match(/og:title" content="([^"]+)"/);
      if (titleMatch && titleMatch[1]) {
        const title = titleMatch[1].replace(/ \| Instagram/, '').trim();
        if (title && title !== "Instagram") {
          state.instagramTitles.set(url, title);
          persistInstagramTitles();
          return title;
        }
      }
    }
  } catch (e) {
    console.debug("Instagram embed fetch failed:", e);
  }
  
  // Fallback: return a descriptive title based on type
  const fallbackTitle = `Instagram ${info.type} (${info.shortcode})`;
  state.instagramTitles.set(url, fallbackTitle);
  persistInstagramTitles();
  return fallbackTitle;
}

// Auto-detect category as user types/pastes URL + fetch YT/IG title
let titleFetchTimer = null;
linkUrlInput.addEventListener("input", () => {
  const url = linkUrlInput.value.trim();
  if (!url) return;
  const detected = classifyUrl(url);
  linkCategorySelect.value = detected;

  if (detected === "youtube") {
    const isShort = url.includes("/shorts/");
    detectedBadge.textContent = `Detected: YouTube (${isShort ? "Short" : "Video"})`;
    if (!linkTagInput.value) linkTagInput.value = isShort ? "Shorts" : "Video";

    clearTimeout(titleFetchTimer);
    const vid = extractYouTubeId(url);
    if (vid && (!linkTitleInput.value || linkTitleInput.value.startsWith("YouTube"))) {
      titleFetchTimer = setTimeout(async () => {
        detectedBadge.textContent = "Fetching video title...";
        const t = await fetchYouTubeTitle(url);
        if (t) {
          linkTitleInput.value = t;
          detectedBadge.textContent = "Detected: YouTube — title filled";
        } else {
          detectedBadge.textContent = `Detected: YouTube (${isShort ? "Short" : "Video"})`;
        }
      }, 450);
    }
  } else if (detected === "instagram") {
    const info = extractInstagramInfo(url);
    detectedBadge.textContent = `Detected: Instagram (${info.type})`;
    if (!linkTagInput.value) linkTagInput.value = info.type;

    // Fetch Instagram title
    clearTimeout(titleFetchTimer);
    if (!linkTitleInput.value || linkTitleInput.value.startsWith("Instagram")) {
      titleFetchTimer = setTimeout(async () => {
        detectedBadge.textContent = "Fetching Instagram title...";
        const t = await fetchInstagramTitle(url);
        if (t && !t.startsWith("Instagram ")) {
          linkTitleInput.value = t;
          detectedBadge.textContent = "Detected: Instagram — title filled";
        } else {
          detectedBadge.textContent = `Detected: Instagram (${info.type})`;
        }
      }, 450);
    }
  } else {
    const host = getHostLabel(url);
    detectedBadge.textContent = `Detected: Others (${host})`;
    if (!linkTagInput.value) linkTagInput.value = "Home Inspiration";
  }
});

// Save New Link OR Update Edited Link
addLinkForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const isEditing = Boolean(state.editingItem);
  const editingTarget = state.editingItem;

  saveLinkBtn.disabled = true;
  saveLinkBtn.textContent = isEditing ? "Updating..." : "Saving...";

  const url = linkUrlInput.value.trim();
  const category = linkCategorySelect.value;
  let title = linkTitleInput.value.trim();
  const tag = linkTagInput.value.trim() || "Inspiration";
  const notes = linkNotesInput.value.trim();
  const videoId = category === "youtube" ? extractYouTubeId(url) : null;

  if (category === "youtube" && videoId && (!title || title.startsWith("YouTube"))) {
    const ytTitle = await fetchYouTubeTitle(url);
    if (ytTitle) title = ytTitle;
  }
  if (category === "instagram" && (!title || title.startsWith("Instagram"))) {
    const igTitle = await fetchInstagramTitle(url);
    if (igTitle && !igTitle.startsWith("Instagram ")) title = igTitle;
  }
  if (!title) title = "New Inspiration";

  const resolvedSource =
    category === "youtube"
      ? "YouTube"
      : category === "instagram"
      ? "Instagram"
      : getHostLabel(url);

  // EDIT FLOW
  if (isEditing && editingTarget) {
    // Check if URL changed to an existing entry (excluding current item)
    const urlKey = url.trim().toLowerCase();
    const currentUrlKey = editingTarget.url.trim().toLowerCase();
    if (urlKey !== currentUrlKey) {
      const allItems = [...state.cloudItems, ...state.baseItems, ...state.localUserItems];
      const duplicate = allItems.find(i => i.url.trim().toLowerCase() === urlKey && i.id !== editingTarget.id);
      if (duplicate) {
        const sourceLabel = duplicate.isCloud ? "Cloud" : (duplicate.id.startsWith("local-") ? "Local" : "Base JSON");
        const proceed = confirm(
          `⚠️ Another entry already has this URL in ${sourceLabel}:\n\n` +
          `Title: "${duplicate.title}"\n` +
          `Category: ${duplicate.category}\n` +
          `Tag: ${duplicate.tag || "—"}\n\n` +
          `Update with this URL anyway?`
        );
        if (!proceed) {
          saveLinkBtn.disabled = false;
          saveLinkBtn.textContent = "Update Entry";
          return;
        }
      }
    }

    try {
      if (editingTarget.isCloud && editingTarget.firestoreId) {
        await updateDoc(doc(db, LINKS_COLLECTION, editingTarget.firestoreId), {
          url,
          category,
          platform: category,
          title,
          tag,
          notes,
          source: resolvedSource,
          videoId,
          updatedAt: serverTimestamp()
        });
        showToast("Entry updated in Cloud!");
      } else {
        // Update local user item if present, or override base JSON item
        const updatedLocalRaw = {
          ...editingTarget,
          url,
          category,
          platform: category,
          title,
          tag,
          notes,
          source: resolvedSource,
          videoId,
          thumbnail: videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : null
        };

        const idx = state.localUserItems.findIndex((i) => i.id === editingTarget.id);
        if (idx !== -1) {
          state.localUserItems[idx] = normalizeItem(updatedLocalRaw, false);
        } else {
          state.localUserItems.unshift(normalizeItem(updatedLocalRaw, false));
          state.baseItems = state.baseItems.filter((i) => i.id !== editingTarget.id);
        }
        localStorage.setItem("sgh_user_links", JSON.stringify(state.localUserItems));
        mergeAndRefresh();
        showToast("Entry updated!");

        // Also promote edited local/JSON entry to Cloud if available
        try {
          await addDoc(collection(db, LINKS_COLLECTION), {
            url,
            category,
            platform: category,
            title,
            tag,
            notes,
            source: resolvedSource,
            videoId,
            favorite: Boolean(editingTarget.favorite || state.localFavorites.has(editingTarget.id)),
            createdAt: serverTimestamp()
          });
        } catch (cloudErr) {
          console.warn("Cloud sync on local edit skipped:", cloudErr.message);
        }
      }
      closeModal();
    } catch (err) {
      console.error("Update failed:", err);
      showToast("Failed to update entry");
    } finally {
      saveLinkBtn.disabled = false;
      saveLinkBtn.textContent = "Save to Sweet Green Home";
    }
    return;
  }

  // CREATE FLOW - Check for duplicates
  const urlKey = url.trim().toLowerCase();
  const allItems = [...state.cloudItems, ...state.baseItems, ...state.localUserItems];
  const duplicate = allItems.find(i => i.url.trim().toLowerCase() === urlKey);
  if (duplicate) {
    const sourceLabel = duplicate.isCloud ? "Cloud" : (duplicate.id.startsWith("local-") ? "Local" : "Base JSON");
    const proceed = confirm(
      `⚠️ This link already exists in ${sourceLabel}:\n\n` +
      `Title: "${duplicate.title}"\n` +
      `Category: ${duplicate.category}\n` +
      `Tag: ${duplicate.tag || "—"}\n\n` +
      `Add anyway?`
    );
    if (!proceed) {
      saveLinkBtn.disabled = false;
      saveLinkBtn.textContent = "Save to Sweet Green Home";
      return;
    }
  }

  const newItemRaw = {
    id: "local-" + Date.now(),
    url,
    category,
    platform: category,
    title,
    tag,
    notes,
    source: resolvedSource,
    videoId,
    thumbnail: videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : null,
    favorite: false,
    shortlisted: false,
    addedAt: new Date().toISOString().slice(0, 10)
  };

  const normalized = normalizeItem(newItemRaw, false);
  state.localUserItems.unshift(normalized);
  localStorage.setItem("sgh_user_links", JSON.stringify(state.localUserItems));
  mergeAndRefresh();
  showToast("Saved locally!");
  closeModal();

  try {
    await addDoc(collection(db, LINKS_COLLECTION), {
      url,
      category,
      platform: category,
      title,
      tag,
      notes,
      source: normalized.source,
      videoId,
      favorite: false,
      createdAt: serverTimestamp()
    });
    showToast("Saved to Cloud as well!");
  } catch (error) {
    console.warn("Cloud save skipped (rules or network):", error.message);
  } finally {
    saveLinkBtn.disabled = false;
    saveLinkBtn.textContent = "Save to Sweet Green Home";
  }
});

// One-click Batch Upload of local JSON links into Firestore
seedFirebaseBtn.addEventListener("click", async () => {
  const existingUrls = new Set(state.cloudItems.map((i) => i.url.trim().toLowerCase()));
  const toUpload = state.baseItems.filter((i) => !existingUrls.has(i.url.trim().toLowerCase()));

  if (toUpload.length === 0) {
    showToast("All JSON links are already synced in Firebase!");
    return;
  }

  if (!confirm(`Upload ${toUpload.length} links from sweet-home.json into your Firebase Firestore database?`)) {
    return;
  }

  seedFirebaseBtn.disabled = true;
  seedFirebaseBtn.textContent = "Syncing...";

  try {
    const chunkSize = 450;
    for (let i = 0; i < toUpload.length; i += chunkSize) {
      const batch = writeBatch(db);
      const chunk = toUpload.slice(i, i + chunkSize);

      chunk.forEach((item) => {
        const newDocRef = doc(collection(db, LINKS_COLLECTION));
        batch.set(newDocRef, {
          url: item.url,
          category: item.category,
          platform: item.category,
          title: item.title,
          tag: item.tag || "Inspiration",
          notes: item.notes || "",
          source: item.source || getHostLabel(item.url),
          videoId: item.videoId || null,
          favorite: state.localFavorites.has(item.id) || item.favorite,
          createdAt: serverTimestamp()
        });
      });

      await batch.commit();
    }
    showToast(`Uploaded ${toUpload.length} links to Firebase!`);
  } catch (err) {
    console.error("Batch sync failed:", err);
    showToast("Cloud sync failed. Check Firestore rules.");
  } finally {
    seedFirebaseBtn.disabled = false;
    seedFirebaseBtn.textContent = "Sync JSON to Cloud";
  }
});

// ===== NEW: Cleanup/Validation Tools =====

// Validate all YouTube links and show broken ones
async function validateAllYouTubeLinks() {
  const ytItems = state.mergedItems.filter(i => i.category === "youtube");
  showToast(`Validating ${ytItems.length} YouTube links...`);
  
  const broken = [];
  const valid = [];
  
  for (const item of ytItems) {
    const isValid = await validateYouTubeVideo(item.url);
    if (isValid) {
      valid.push(item);
    } else {
      broken.push(item);
    }
  }
  
  console.log("=== YOUTUBE VALIDATION RESULTS ===");
  console.log(`Total: ${ytItems.length}, Valid: ${valid.length}, Broken: ${broken.length}`);
  console.log("Broken links:", broken.map(b => ({ title: b.title, url: b.url })));
  
  // Show results
  if (broken.length > 0) {
    const result = confirm(
      `Found ${broken.length} broken YouTube links out of ${ytItems.length} total.\n\n` +
      `Broken examples:\n${broken.slice(0, 5).map(b => `• ${b.title || b.url}`).join('\n')}\n${broken.length > 5 ? '...' : ''}\n\n` +
      `Open console for full list. Delete broken links from cloud?`
    );
    
    if (result) {
      await deleteBrokenYouTubeLinks(broken);
    }
  } else {
    showToast(`All ${ytItems.length} YouTube links are valid!`);
  }
  
  return { valid, broken };
}

// Delete broken YouTube links from Firestore
async function deleteBrokenYouTubeLinks(brokenItems) {
  let deleted = 0;
  for (const item of brokenItems) {
    if (item.isCloud && item.firestoreId) {
      try {
        await deleteDoc(doc(db, LINKS_COLLECTION, item.firestoreId));
        state.deletedUrls.add(item.url.trim().toLowerCase());
        deleted++;
      } catch (err) {
        console.error("Failed to delete:", item.url, err);
      }
    }
  }
  persistDeletedUrls();
  showToast(`Deleted ${deleted} broken YouTube links from cloud.`);
  // onSnapshot will trigger refresh
}

// Export clean YouTube links data
function exportCleanYouTubeLinks() {
  const ytItems = state.mergedItems.filter(i => i.category === "youtube");
  const validItems = ytItems.filter(item => state.validatedYouTube.get(item.url) !== false);
  
  const cleanData = validItems.map(item => ({
    title: item.title,
    url: item.url,
    tag: item.tag,
    notes: item.notes,
    videoId: item.videoId,
    source: item.source
  }));
  
  const blob = new Blob([JSON.stringify(cleanData, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "clean-youtube-links.json";
  a.click();
  URL.revokeObjectURL(url);
  
  showToast(`Exported ${cleanData.length} clean YouTube links.`);
  return cleanData;
}

// Fetch all Instagram titles (for the 494 entries)
async function fetchAllInstagramTitles() {
  const igItems = state.mergedItems.filter(i => i.category === "instagram");
  showToast(`Fetching titles for ${igItems.length} Instagram links...`);
  
  let updated = 0;
  for (const item of igItems) {
    // Skip if already has a good title (not generic)
    if (item.title && !item.title.startsWith("Instagram ")) continue;
    
    const title = await fetchInstagramTitle(item.url);
    if (title && !title.startsWith("Instagram ") && title !== item.title) {
      // Update in cloud if it's a cloud item
      if (item.isCloud && item.firestoreId) {
        try {
          await updateDoc(doc(db, LINKS_COLLECTION, item.firestoreId), {
            title: title,
            updatedAt: serverTimestamp()
          });
          updated++;
        } catch (err) {
          console.error("Failed to update IG title:", item.url, err);
        }
      } else if (!item.isCloud) {
        // Update local
        const idx = state.localUserItems.findIndex(i => i.id === item.id);
        if (idx !== -1) {
          state.localUserItems[idx].title = title;
          updated++;
        } else {
          const baseIdx = state.baseItems.findIndex(i => i.id === item.id);
          if (baseIdx !== -1) {
            state.baseItems[baseIdx].title = title;
            updated++;
          }
        }
      }
    }
    // Small delay to avoid rate limiting
    await new Promise(r => setTimeout(r, 100));
  }
  
  if (!item.isCloud) {
    localStorage.setItem("sgh_user_links", JSON.stringify(state.localUserItems));
  }
  
  showToast(`Updated ${updated} Instagram titles. Refreshing...`);
  mergeAndRefresh();
}

// Make cleanup functions globally accessible for console use
window.sghTools = {
  validateAllYouTubeLinks,
  deleteBrokenYouTubeLinks,
  exportCleanYouTubeLinks,
  fetchAllInstagramTitles,
  getState: () => state
};

// Tab & Filter Listeners
document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach((b) => {
      b.classList.remove("active");
      b.setAttribute("aria-selected", "false");
    });
    btn.classList.add("active");
    btn.setAttribute("aria-selected", "true");
    state.activeCategory = btn.dataset.category;
    renderCards(true);
  });
});

document.querySelectorAll(".stat-tile").forEach((tile) => {
  tile.addEventListener("click", () => {
    const targetCat = tile.dataset.filterJump;
    const matchingTab = document.querySelector(`.tab-btn[data-category="${targetCat}"]`);
    if (matchingTab) matchingTab.click();
  });
});

searchInput.addEventListener("input", (e) => {
  state.searchQuery = e.target.value;
  renderCards(true);
});

tagFilter.addEventListener("change", (e) => {
  state.activeTag = e.target.value;
  renderCards(true);
});

favoritesOnlyToggle.addEventListener("change", (e) => {
  state.favoritesOnly = e.target.checked;
  renderCards(true);
});

loadMoreBtn.addEventListener("click", () => {
  state.visibleLimit += state.pageStep;
  renderCards(false);
});

openAddModalBtn.addEventListener("click", openModal);
closeModalBtn.addEventListener("click", closeModal);
cancelModalBtn.addEventListener("click", closeModal);
addLinkModal.addEventListener("click", (e) => {
  if (e.target === addLinkModal) closeModal();
});

// Initial GSAP Ambient & Hero Animations
function initPageAnimations() {
  if (typeof gsap === "undefined") return;
  gsap.to(".orb-emerald", { x: 45, y: 35, duration: 9, repeat: -1, yoyo: true, ease: "sine.inOut" });
  gsap.to(".orb-sage", { x: -40, y: 50, duration: 11, repeat: -1, yoyo: true, ease: "sine.inOut" });
  gsap.to(".orb-gold", { x: 35, y: -30, duration: 10, repeat: -1, yoyo: true, ease: "sine.inOut" });

  gsap.from(".glass-header", { y: -24, opacity: 0, duration: 0.6, ease: "power3.out" });
  gsap.from(".hero-panel", { y: 28, opacity: 0, duration: 0.7, delay: 0.1, ease: "power3.out" });
  gsap.from(".controls-bar", { y: 20, opacity: 0, duration: 0.6, delay: 0.2, ease: "power3.out" });
}

// Boot Sequence
(async function init() {
  initPageAnimations();
  await loadBaseJson();
  mergeAndRefresh();
  subscribeToFirestore();
})();