(function () {
  "use strict";

  if (window.__playlistShufflerUiInit) {
    return;
  }
  window.__playlistShufflerUiInit = true;

  var STYLE_ID = "jf-playlist-shuffler-style";
  var DETAIL_BAR_CLASS = "jfps-detail-bar";
  var EDITOR_BAR_CLASS = "jfps-editor-bar";
  var SHUFFLE_TAG_RE = /^shuffle(?::(?:random|balanced|unwatched|least-played))?$/i;
  var SYNC_TAG = "sync-shows";
  var SYNC_TAG_RE = /^sync-shows$/i;

  var MODES = [
    {
      key: "off",
      tag: null,
      label: "Off",
      editorLabel: "Off",
      title: "Disable auto-shuffle (keep manual order)"
    },
    {
      key: "random",
      tag: "shuffle",
      label: "Random",
      editorLabel: "shuffle",
      title: "Tag: shuffle - random order"
    },
    {
      key: "balanced",
      tag: "shuffle:balanced",
      label: "Balanced",
      editorLabel: "shuffle:balanced",
      title: "Tag: shuffle:balanced - avoid back-to-back episodes from the same show"
    },
    {
      key: "unwatched",
      tag: "shuffle:unwatched",
      label: "Unwatched",
      editorLabel: "shuffle:unwatched",
      title: "Tag: shuffle:unwatched - unwatched items shuffled first"
    },
    {
      key: "least-played",
      tag: "shuffle:least-played",
      label: "Least Played",
      editorLabel: "shuffle:least-played",
      title: "Tag: shuffle:least-played - favor least-played items"
    }
  ];

  var lastCheckedPage = null;
  var lastCheckedItemId = null;
  var pendingItemId = null;
  var syncTimer = null;
  var editorTagObservers = new WeakMap();

  function isShuffleTag(tag) {
    return SHUFFLE_TAG_RE.test(String(tag || "").trim());
  }

  function isSyncTag(tag) {
    return SYNC_TAG_RE.test(String(tag || "").trim());
  }

  function hasSyncTag(tags) {
    var list = Array.isArray(tags) ? tags : [];
    for (var i = 0; i < list.length; i += 1) {
      if (isSyncTag(list[i])) {
        return true;
      }
    }
    return false;
  }

  function detectModeFromTags(tags) {
    var list = Array.isArray(tags) ? tags : [];
    for (var i = 0; i < list.length; i += 1) {
      var t = String(list[i] || "").trim().toLowerCase();
      if (t === "shuffle" || t === "shuffle:random") {
        return "random";
      }
      if (t === "shuffle:balanced") {
        return "balanced";
      }
      if (t === "shuffle:unwatched") {
        return "unwatched";
      }
      if (t === "shuffle:least-played") {
        return "least-played";
      }
    }
    return "off";
  }

  function getModeByKey(key) {
    for (var i = 0; i < MODES.length; i += 1) {
      if (MODES[i].key === key) {
        return MODES[i];
      }
    }
    return MODES[0];
  }

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) {
      return;
    }
    var style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = [
      ".jfps-bar {",
      "  display: flex;",
      "  flex-wrap: wrap;",
      "  align-items: center;",
      "  gap: 8px 10px;",
      "  margin: 0.75em 0 1em;",
      "  padding: 10px 14px;",
      "  border-radius: 10px;",
      "  background: rgba(255, 255, 255, 0.06);",
      "  border: 1px solid rgba(255, 255, 255, 0.12);",
      "  backdrop-filter: blur(8px);",
      "  font-size: 0.9em;",
      "}",
      ".jfps-editor-bar {",
      "  margin: 0.5em 0 0.75em;",
      "}",
      ".jfps-label {",
      "  font-weight: 600;",
      "  color: rgba(255, 255, 255, 0.9);",
      "  margin-right: 2px;",
      "  white-space: nowrap;",
      "}",
      ".jfps-pills {",
      "  display: flex;",
      "  flex-wrap: wrap;",
      "  align-items: center;",
      "  gap: 6px;",
      "}",
      ".jfps-pill {",
      "  appearance: none;",
      "  -webkit-appearance: none;",
      "  border: 1px solid rgba(255, 255, 255, 0.2);",
      "  background: rgba(255, 255, 255, 0.08);",
      "  color: rgba(255, 255, 255, 0.9);",
      "  border-radius: 999px;",
      "  padding: 5px 12px;",
      "  font-size: 0.85em;",
      "  line-height: 1.2;",
      "  cursor: pointer;",
      "  transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;",
      "}",
      ".jfps-pill:hover:not(:disabled) {",
      "  background: rgba(0, 164, 220, 0.22);",
      "  border-color: rgba(0, 164, 220, 0.65);",
      "}",
      ".jfps-pill.is-active {",
      "  background: #00a4dc;",
      "  border-color: #00a4dc;",
      "  color: #ffffff;",
      "  font-weight: 600;",
      "}",
      ".jfps-pill:disabled {",
      "  opacity: 0.55;",
      "  cursor: wait;",
      "}",
      ".jfps-divider {",
      "  width: 1px;",
      "  height: 18px;",
      "  background: rgba(255, 255, 255, 0.18);",
      "  margin: 0 4px;",
      "}",
      ".jfps-status {",
      "  font-size: 0.82em;",
      "  color: rgba(255, 255, 255, 0.72);",
      "  margin-left: 4px;",
      "}",
      ".jfps-status.is-error {",
      "  color: #ff8a80;",
      "}"
    ].join("\n");
    (document.head || document.documentElement).appendChild(style);
  }

  function getApiClient() {
    var api = window.ApiClient;
    if (!api || typeof api.getCurrentUserId !== "function") {
      return null;
    }
    var userId = api.getCurrentUserId();
    if (!userId) {
      return null;
    }
    return { api: api, userId: userId };
  }

  function getCurrentItemIdFromUrl() {
    var hash = window.location.hash || "";
    var qIndex = hash.indexOf("?");
    if (qIndex !== -1 && hash.indexOf("details") !== -1) {
      var hashParams = new URLSearchParams(hash.slice(qIndex + 1));
      var hid = hashParams.get("id");
      if (hid) {
        return hid;
      }
    }
    if (window.location.search && window.location.pathname.indexOf("details") !== -1) {
      var searchParams = new URLSearchParams(window.location.search);
      var sid = searchParams.get("id");
      if (sid) {
        return sid;
      }
    }
    return null;
  }

  function setActivePill(bar, activeKey, syncEnabled) {
    var buttons = bar.querySelectorAll(".jfps-pill");
    for (var i = 0; i < buttons.length; i += 1) {
      var btn = buttons[i];
      if (btn.getAttribute("data-sync-toggle") === "true") {
        if (syncEnabled) {
          btn.classList.add("is-active");
          btn.setAttribute("aria-pressed", "true");
        } else {
          btn.classList.remove("is-active");
          btn.setAttribute("aria-pressed", "false");
        }
        continue;
      }
      if (btn.getAttribute("data-mode") === activeKey) {
        btn.classList.add("is-active");
        btn.setAttribute("aria-pressed", "true");
      } else {
        btn.classList.remove("is-active");
        btn.setAttribute("aria-pressed", "false");
      }
    }
  }

  function setBarDisabled(bar, disabled) {
    var buttons = bar.querySelectorAll(".jfps-pill");
    for (var i = 0; i < buttons.length; i += 1) {
      buttons[i].disabled = disabled;
    }
  }

  function saveUpdatedItem(api, itemId, item) {
    // ApiClient.prototype.updateItem(item) takes 1 argument in Jellyfin Web 13.0;
    // POST directly to Items/{itemId} so both legacy and SDK clients work reliably.
    return Promise.resolve(
      api.ajax({
        type: "POST",
        url: api.getUrl("Items/" + itemId),
        data: JSON.stringify(item),
        contentType: "application/json"
      })
    );
  }

  function removeStaleDetailBars(exceptBar) {
    var existing = document.querySelectorAll("." + DETAIL_BAR_CLASS);
    for (var i = 0; i < existing.length; i += 1) {
      if (existing[i] !== exceptBar && existing[i].parentNode) {
        existing[i].parentNode.removeChild(existing[i]);
      }
    }
  }

  function buildDetailBar(itemId, initialTags) {
    var bar = document.createElement("div");
    bar.className = "jfps-bar " + DETAIL_BAR_CLASS;
    bar.setAttribute("data-item-id", itemId);

    var label = document.createElement("span");
    label.className = "jfps-label";
    label.textContent = "Auto-Shuffle:";
    bar.appendChild(label);

    var pillsWrap = document.createElement("div");
    pillsWrap.className = "jfps-pills";
    bar.appendChild(pillsWrap);

    var status = document.createElement("span");
    status.className = "jfps-status";
    bar.appendChild(status);

    var activeModeKey = detectModeFromTags(initialTags);
    var activeSync = hasSyncTag(initialTags);
    var activeMode = getModeByKey(activeModeKey);
    var statusParts = [];
    statusParts.push(activeMode.tag ? "Tag: " + activeMode.tag : "Manual order");
    if (activeSync) {
      statusParts.push("sync-shows");
    }
    status.textContent = statusParts.join(" | ");

    MODES.forEach(function (mode) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "jfps-pill";
      btn.setAttribute("data-mode", mode.key);
      btn.title = mode.title;
      btn.textContent = mode.label;
      btn.addEventListener("click", function () {
        var ctx = getApiClient();
        if (!ctx) {
          status.textContent = "Not logged in";
          status.classList.add("is-error");
          return;
        }
        setBarDisabled(bar, true);
        status.classList.remove("is-error");
        status.textContent = "Saving...";

        var savedSync = activeSync;
        Promise.resolve(ctx.api.getItem(ctx.userId, itemId))
          .then(function (fresh) {
            var existingTags = Array.isArray(fresh.Tags) ? fresh.Tags : [];
            var nextTags = existingTags.filter(function (t) {
              return !isShuffleTag(t);
            });
            if (mode.tag) {
              nextTags.push(mode.tag);
            }
            savedSync = hasSyncTag(nextTags);
            fresh.Tags = nextTags;
            return saveUpdatedItem(ctx.api, itemId, fresh);
          })
          .then(function () {
            activeModeKey = mode.key;
            activeSync = savedSync;
            setActivePill(bar, activeModeKey, activeSync);
            status.textContent = mode.tag
              ? "Saved (tag: " + mode.tag + ") - shuffles within ~30s"
              : "Saved - auto-shuffle off";
          })
          .catch(function (err) {
            status.classList.add("is-error");
            status.textContent = "Save failed" + (err && err.status ? " (" + err.status + ")" : "");
          })
          .then(function () {
            setBarDisabled(bar, false);
          });
      });
      pillsWrap.appendChild(btn);
    });

    var divider = document.createElement("span");
    divider.className = "jfps-divider";
    divider.setAttribute("aria-hidden", "true");
    pillsWrap.appendChild(divider);

    var syncBtn = document.createElement("button");
    syncBtn.type = "button";
    syncBtn.className = "jfps-pill";
    syncBtn.setAttribute("data-sync-toggle", "true");
    syncBtn.title = "Tag: sync-shows - automatically add new episodes from shows in this playlist";
    syncBtn.textContent = "Sync New Episodes";
    syncBtn.addEventListener("click", function () {
      var ctx = getApiClient();
      if (!ctx) {
        status.textContent = "Not logged in";
        status.classList.add("is-error");
        return;
      }
      setBarDisabled(bar, true);
      status.classList.remove("is-error");
      status.textContent = "Saving...";

      var nextSyncState = false;
      var currentShuffleKey = activeModeKey;
      Promise.resolve(ctx.api.getItem(ctx.userId, itemId))
        .then(function (fresh) {
          var existingTags = Array.isArray(fresh.Tags) ? fresh.Tags : [];
          var currentlyOn = hasSyncTag(existingTags);
          var nextTags = existingTags.filter(function (t) {
            return !isSyncTag(t);
          });
          nextSyncState = !currentlyOn;
          if (nextSyncState) {
            nextTags.push(SYNC_TAG);
          }
          currentShuffleKey = detectModeFromTags(nextTags);
          fresh.Tags = nextTags;
          return saveUpdatedItem(ctx.api, itemId, fresh);
        })
        .then(function () {
          activeModeKey = currentShuffleKey;
          activeSync = nextSyncState;
          setActivePill(bar, activeModeKey, activeSync);
          status.textContent = nextSyncState
            ? "Saved (sync-shows on) - checks every 5m"
            : "Saved (sync-shows off)";
        })
        .catch(function (err) {
          status.classList.add("is-error");
          status.textContent = "Save failed" + (err && err.status ? " (" + err.status + ")" : "");
        })
        .then(function () {
          setBarDisabled(bar, false);
        });
    });
    pillsWrap.appendChild(syncBtn);

    setActivePill(bar, activeModeKey, activeSync);
    return bar;
  }

  function findActiveDetailPage() {
    var pages = document.querySelectorAll("#itemDetailPage, .itemDetailPage");
    for (var i = 0; i < pages.length; i += 1) {
      if (!pages[i].classList.contains("hide")) {
        return pages[i];
      }
    }
    return null;
  }

  function insertDetailBar(pageEl, bar) {
    var section = pageEl.querySelector(".detailPagePrimaryContent .detailSection");
    if (section) {
      section.insertBefore(bar, section.firstChild);
      return;
    }
    var mainButtons = pageEl.querySelector(".mainDetailButtons");
    if (mainButtons && mainButtons.parentNode) {
      mainButtons.parentNode.insertBefore(bar, mainButtons.nextSibling);
    }
  }

  function syncDetailPage() {
    var pageEl = findActiveDetailPage();
    var itemId = getCurrentItemIdFromUrl();
    if (!pageEl || !itemId) {
      removeStaleDetailBars(null);
      lastCheckedPage = null;
      lastCheckedItemId = null;
      pendingItemId = null;
      return;
    }

    var existingBar = pageEl.querySelector("." + DETAIL_BAR_CLASS);
    if (existingBar && existingBar.getAttribute("data-item-id") === itemId) {
      removeStaleDetailBars(existingBar);
      return;
    }
    if (lastCheckedPage === pageEl && lastCheckedItemId === itemId) {
      removeStaleDetailBars(null);
      return;
    }
    if (pendingItemId === itemId) {
      return;
    }

    var ctx = getApiClient();
    if (!ctx) {
      return;
    }

    pendingItemId = itemId;
    Promise.resolve(ctx.api.getItem(ctx.userId, itemId))
      .then(function (item) {
        if (pendingItemId !== itemId) {
          return;
        }
        pendingItemId = null;
        if (getCurrentItemIdFromUrl() !== itemId) {
          return;
        }
        var currentPage = findActiveDetailPage();
        if (!currentPage) {
          return;
        }
        lastCheckedPage = currentPage;
        lastCheckedItemId = itemId;

        if (!item || item.Type !== "Playlist") {
          removeStaleDetailBars(null);
          return;
        }
        removeStaleDetailBars(null);
        var bar = buildDetailBar(itemId, item.Tags || []);
        insertDetailBar(currentPage, bar);
      })
      .catch(function () {
        if (pendingItemId === itemId) {
          pendingItemId = null;
        }
      });
  }

  function readEditorTags(listTagsEl) {
    var nodes = listTagsEl.querySelectorAll(".textValue");
    var tags = [];
    for (var i = 0; i < nodes.length; i += 1) {
      tags.push(nodes[i].textContent || "");
    }
    return tags;
  }

  function reindexEditorRemoveButtons(listTagsEl) {
    var buttons = listTagsEl.querySelectorAll(".btnRemoveFromEditorList");
    for (var i = 0; i < buttons.length; i += 1) {
      buttons[i].setAttribute("data-index", String(i));
    }
  }

  function createNativeTagListItem(tagText) {
    var row = document.createElement("div");
    row.className = "listItem";

    var icon = document.createElement("span");
    icon.className = "material-icons listItemIcon live_tv";
    icon.setAttribute("aria-hidden", "true");
    icon.style.backgroundColor = "#333";
    row.appendChild(icon);

    var body = document.createElement("div");
    body.className = "listItemBody";
    var textVal = document.createElement("div");
    textVal.className = "textValue";
    textVal.textContent = tagText;
    body.appendChild(textVal);
    row.appendChild(body);

    var btn = document.createElement("button");
    btn.type = "button";
    btn.setAttribute("is", "paper-icon-button-light");
    btn.className = "btnRemoveFromEditorList autoSize";
    var delIcon = document.createElement("span");
    delIcon.className = "material-icons delete";
    delIcon.setAttribute("aria-hidden", "true");
    btn.appendChild(delIcon);
    row.appendChild(btn);

    return row;
  }

  function applyEditorTagMode(listTagsEl, bar, mode) {
    var currentTags = readEditorTags(listTagsEl);
    var currentMode = detectModeFromTags(currentTags);
    var items = listTagsEl.querySelectorAll(".listItem");
    for (var i = 0; i < items.length; i += 1) {
      var valEl = items[i].querySelector(".textValue");
      if (valEl && isShuffleTag(valEl.textContent)) {
        items[i].parentNode.removeChild(items[i]);
      }
    }

    var shouldAdd = mode.tag !== null && currentMode !== mode.key;
    if (shouldAdd) {
      listTagsEl.appendChild(createNativeTagListItem(mode.tag));
    }
    reindexEditorRemoveButtons(listTagsEl);

    var updatedTags = readEditorTags(listTagsEl);
    setActivePill(bar, detectModeFromTags(updatedTags), hasSyncTag(updatedTags));
  }

  function toggleEditorSyncTag(listTagsEl, bar) {
    var currentlyOn = hasSyncTag(readEditorTags(listTagsEl));
    var items = listTagsEl.querySelectorAll(".listItem");
    for (var i = 0; i < items.length; i += 1) {
      var valEl = items[i].querySelector(".textValue");
      if (valEl && isSyncTag(valEl.textContent)) {
        items[i].parentNode.removeChild(items[i]);
      }
    }
    if (!currentlyOn) {
      listTagsEl.appendChild(createNativeTagListItem(SYNC_TAG));
    }
    reindexEditorRemoveButtons(listTagsEl);

    var updatedTags = readEditorTags(listTagsEl);
    setActivePill(bar, detectModeFromTags(updatedTags), hasSyncTag(updatedTags));
  }

  function buildEditorBar(listTagsEl) {
    var bar = document.createElement("div");
    bar.className = "jfps-bar " + EDITOR_BAR_CLASS;

    var label = document.createElement("span");
    label.className = "jfps-label";
    label.textContent = "Auto-Shuffle tags:";
    bar.appendChild(label);

    var pillsWrap = document.createElement("div");
    pillsWrap.className = "jfps-pills";
    bar.appendChild(pillsWrap);

    var editorOrder = ["random", "balanced", "unwatched", "least-played", "off"];
    editorOrder.forEach(function (key) {
      var mode = getModeByKey(key);
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "jfps-pill";
      btn.setAttribute("data-mode", mode.key);
      btn.title = mode.title;
      btn.textContent = mode.editorLabel;
      btn.addEventListener("click", function () {
        applyEditorTagMode(listTagsEl, bar, mode);
      });
      pillsWrap.appendChild(btn);
    });

    var divider = document.createElement("span");
    divider.className = "jfps-divider";
    divider.setAttribute("aria-hidden", "true");
    pillsWrap.appendChild(divider);

    var syncBtn = document.createElement("button");
    syncBtn.type = "button";
    syncBtn.className = "jfps-pill";
    syncBtn.setAttribute("data-sync-toggle", "true");
    syncBtn.title = "Tag: sync-shows - automatically add new episodes from shows in this playlist";
    syncBtn.textContent = SYNC_TAG;
    syncBtn.addEventListener("click", function () {
      toggleEditorSyncTag(listTagsEl, bar);
    });
    pillsWrap.appendChild(syncBtn);

    var initTags = readEditorTags(listTagsEl);
    setActivePill(bar, detectModeFromTags(initTags), hasSyncTag(initTags));
    return bar;
  }

  function syncTagEditors() {
    var tagLists = document.querySelectorAll("#listTags");
    for (var i = 0; i < tagLists.length; i += 1) {
      var listTagsEl = tagLists[i];
      var parent = listTagsEl.parentNode;
      if (!parent) {
        continue;
      }
      var prev = listTagsEl.previousElementSibling;
      if (prev && prev.classList.contains(EDITOR_BAR_CLASS)) {
        var curTags = readEditorTags(listTagsEl);
        setActivePill(prev, detectModeFromTags(curTags), hasSyncTag(curTags));
        continue;
      }
      var bar = buildEditorBar(listTagsEl);
      parent.insertBefore(bar, listTagsEl);

      if (!editorTagObservers.has(listTagsEl) && typeof MutationObserver === "function") {
        (function (targetList, targetBar) {
          var obs = new MutationObserver(function () {
            var nextTags = readEditorTags(targetList);
            setActivePill(targetBar, detectModeFromTags(nextTags), hasSyncTag(nextTags));
          });
          obs.observe(targetList, { childList: true, subtree: true, characterData: true });
          editorTagObservers.set(targetList, obs);
        })(listTagsEl, bar);
      }
    }
  }

  function syncAll() {
    injectStyles();
    syncDetailPage();
    syncTagEditors();
  }

  function scheduleSync(delayMs) {
    if (syncTimer !== null) {
      clearTimeout(syncTimer);
    }
    syncTimer = setTimeout(function () {
      syncTimer = null;
      syncAll();
    }, typeof delayMs === "number" ? delayMs : 120);
  }

  window.addEventListener("hashchange", function () {
    lastCheckedItemId = null;
    scheduleSync(80);
  });

  document.addEventListener("viewshow", function () {
    lastCheckedItemId = null;
    scheduleSync(80);
  });

  function startObserver() {
    if (typeof MutationObserver !== "function" || !document.body) {
      return;
    }
    var observer = new MutationObserver(function () {
      scheduleSync(150);
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      startObserver();
      syncAll();
    });
  } else {
    startObserver();
    syncAll();
  }
})();
