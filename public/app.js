(function () {
  const STORAGE_KEYS = {
    token: 'clickup_dep_tracker_token',
    teamId: 'clickup_dep_tracker_team',
    spaceId: 'clickup_dep_tracker_space',
    listId: 'clickup_dep_tracker_list',
    theme: 'clickup_dep_tracker_theme',
  };

  function heroIcon(pathD, size = 15) {
    return `<svg class="inline-icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${pathD}" /></svg>`;
  }

  const ICONS = {
    checkCircle: (size = 14) =>
      heroIcon('M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z', size),
    clock: (size = 14) =>
      heroIcon('M12 6v6h4.5m4.5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z', size),
    bolt: (size = 14) =>
      heroIcon('m3.75 13.5 10.5-11.25L12 10.5h8.25L9.75 21.75 12 13.5H3.75Z', size),
    exclamationTriangle: (size = 14) =>
      heroIcon('M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z', size),
    arrowTopRight: (size = 14) =>
      heroIcon('M13.5 6H5.25A2.25 2.25 0 0 0 3 8.25v10.5A2.25 2.25 0 0 0 5.25 21h10.5A2.25 2.25 0 0 0 18 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25', size),
  };

  const state = {
    token: localStorage.getItem(STORAGE_KEYS.token) || '',
    demoMode: false,
    teams: [],
    spaces: [],
    lists: [],
    selectedTeamId: localStorage.getItem(STORAGE_KEYS.teamId) || '',
    selectedSpaceId: localStorage.getItem(STORAGE_KEYS.spaceId) || '',
    selectedListId: localStorage.getItem(STORAGE_KEYS.listId) || '',
    rawTasks: [],
    externalTasks: [],
    fetchedAt: null,
    model: null,
    selectedTaskId: null,
    activeView: 'graph',
    kpiFilter: 'all', // all | withDeps | blocked | blockers | resolved | cycles
    autoRefreshTimer: null,
  };

  // DOM References
  const el = {
    teamSelect: document.getElementById('teamSelect'),
    spaceSelect: document.getElementById('spaceSelect'),
    listSelect: document.getElementById('listSelect'),
    refreshBtn: document.getElementById('refreshBtn'),
    autoRefreshCheckbox: document.getElementById('autoRefreshCheckbox'),
    tokenSettingsBtn: document.getElementById('tokenSettingsBtn'),
    themeToggleBtn: document.getElementById('themeToggleBtn'),
    demoBadge: document.getElementById('demoBadge'),
    statusBanner: document.getElementById('statusBanner'),

    kpiTotal: document.getElementById('kpiTotal'),
    kpiLastUpdated: document.getElementById('kpiLastUpdated'),
    kpiWithDeps: document.getElementById('kpiWithDeps'),
    kpiEdgeCount: document.getElementById('kpiEdgeCount'),
    kpiBlocked: document.getElementById('kpiBlocked'),
    kpiBlockers: document.getElementById('kpiBlockers'),
    kpiResolved: document.getElementById('kpiResolved'),
    kpiCycleCard: document.getElementById('kpiCycleCard'),
    kpiCycles: document.getElementById('kpiCycles'),
    kpiCards: document.querySelectorAll('.kpi-card'),

    tabGraph: document.getElementById('tabGraph'),
    tabTable: document.getElementById('tabTable'),
    graphView: document.getElementById('graphView'),
    tableView: document.getElementById('tableView'),
    tableBody: document.getElementById('tableBody'),
    tableEmptyState: document.getElementById('tableEmptyState'),

    searchInput: document.getElementById('searchInput'),
    statusFilter: document.getElementById('statusFilter'),
    assigneeFilter: document.getElementById('assigneeFilter'),
    onlyDepsCheckbox: document.getElementById('onlyDepsCheckbox'),
    onlyActiveBlockedCheckbox: document.getElementById('onlyActiveBlockedCheckbox'),
    hideCompletedCheckbox: document.getElementById('hideCompletedCheckbox'),
    criticalPathCheckbox: document.getElementById('criticalPathCheckbox'),

    graphWrapper: document.getElementById('graphWrapper'),
    graphSvg: document.getElementById('graphSvg'),
    graphViewport: document.getElementById('graphViewport'),
    graphEdges: document.getElementById('graphEdges'),
    graphNodes: document.getElementById('graphNodes'),
    graphEmptyState: document.getElementById('graphEmptyState'),
    emptyStateTitle: document.getElementById('emptyStateTitle'),
    emptyStateDesc: document.getElementById('emptyStateDesc'),
    emptyConnectBtn: document.getElementById('emptyConnectBtn'),
    emptyDemoBtn: document.getElementById('emptyDemoBtn'),

    zoomInBtn: document.getElementById('zoomInBtn'),
    zoomOutBtn: document.getElementById('zoomOutBtn'),
    fitBtn: document.getElementById('fitBtn'),
    resetLayoutBtn: document.getElementById('resetLayoutBtn'),

    inspectorDrawer: document.getElementById('inspectorDrawer'),
    inspectorId: document.getElementById('inspectorId'),
    inspectorExternalBadge: document.getElementById('inspectorExternalBadge'),
    inspectorBody: document.getElementById('inspectorBody'),
    closeInspectorBtn: document.getElementById('closeInspectorBtn'),

    tokenModal: document.getElementById('tokenModal'),
    tokenInput: document.getElementById('tokenInput'),
    modalError: document.getElementById('modalError'),
    closeModalBtn: document.getElementById('closeModalBtn'),
    clearTokenBtn: document.getElementById('clearTokenBtn'),
    loadDemoBtn: document.getElementById('loadDemoBtn'),
    saveTokenBtn: document.getElementById('saveTokenBtn'),
  };

  const graphRenderer = new window.DependencyGraph.DependencyGraphRenderer({
    wrapper: el.graphWrapper,
    svg: el.graphSvg,
    viewport: el.graphViewport,
    edgesGroup: el.graphEdges,
    nodesGroup: el.graphNodes,
    onSelectNode: (taskId) => {
      state.selectedTaskId = taskId;
      renderInspector();
    },
  });

  function showBanner(message, type = 'info') {
    if (!message) {
      el.statusBanner.classList.add('hidden');
      return;
    }
    el.statusBanner.textContent = message;
    el.statusBanner.className = `status-banner ${type}`;
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatDate(ms) {
    if (!ms) return '—';
    const d = new Date(Number(ms));
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString('tr-TR', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  function formatTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    return d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  async function apiGet(path) {
    const res = await fetch(path, {
      method: 'GET',
      headers: {
        'x-clickup-token': state.token,
      },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `İstek başarısız (${res.status})`);
    }
    return data;
  }

  // --- ClickUp Cascade Loaders ---
  async function loadTeams() {
    showBanner('ClickUp Workspace listesi çekiliyor...', 'info');
    el.teamSelect.disabled = true;
    el.spaceSelect.disabled = true;
    el.listSelect.disabled = true;
    el.refreshBtn.disabled = true;

    try {
      const data = await apiGet('/api/clickup/teams');
      state.teams = data.teams || [];
      el.teamSelect.innerHTML = '<option value="">Workspace seçin...</option>';
      for (const team of state.teams) {
        const opt = document.createElement('option');
        opt.value = team.id;
        opt.textContent = team.name;
        el.teamSelect.appendChild(opt);
      }
      el.teamSelect.disabled = false;
      showBanner('');

      if (state.teams.length === 0) {
        showBanner('Bu API Token ile erişilebilir bir ClickUp Workspace bulunamadı.', 'error');
        return;
      }

      const savedTeam = state.teams.find((t) => String(t.id) === String(state.selectedTeamId));
      const targetTeamId = savedTeam ? savedTeam.id : state.teams[0].id;
      el.teamSelect.value = targetTeamId;
      state.selectedTeamId = targetTeamId;
      localStorage.setItem(STORAGE_KEYS.teamId, targetTeamId);
      await loadSpaces(targetTeamId);
    } catch (err) {
      showBanner(`Bağlantı hatası: ${err.message}`, 'error');
      throw err;
    }
  }

  async function loadSpaces(teamId) {
    el.spaceSelect.disabled = true;
    el.listSelect.disabled = true;
    el.refreshBtn.disabled = true;
    if (!teamId) return;

    showBanner('Space listesi yükleniyor...', 'info');
    try {
      const data = await apiGet(`/api/clickup/teams/${encodeURIComponent(teamId)}/spaces`);
      state.spaces = data.spaces || [];
      el.spaceSelect.innerHTML = '<option value="">Space seçin...</option>';
      for (const s of state.spaces) {
        const opt = document.createElement('option');
        opt.value = s.id;
        opt.textContent = s.name;
        el.spaceSelect.appendChild(opt);
      }
      el.spaceSelect.disabled = false;
      showBanner('');

      if (state.spaces.length > 0) {
        const savedSpace = state.spaces.find((s) => String(s.id) === String(state.selectedSpaceId));
        const targetSpaceId = savedSpace ? savedSpace.id : state.spaces[0].id;
        el.spaceSelect.value = targetSpaceId;
        state.selectedSpaceId = targetSpaceId;
        localStorage.setItem(STORAGE_KEYS.spaceId, targetSpaceId);
        await loadLists(targetSpaceId);
      }
    } catch (err) {
      showBanner(`Space yüklenemedi: ${err.message}`, 'error');
    }
  }

  async function loadLists(spaceId) {
    el.listSelect.disabled = true;
    el.refreshBtn.disabled = true;
    if (!spaceId) return;

    showBanner('İterasyon (List) listesi yükleniyor...', 'info');
    try {
      const data = await apiGet(`/api/clickup/spaces/${encodeURIComponent(spaceId)}/lists`);
      el.listSelect.innerHTML = '<option value="">İterasyon / List seçin...</option>';

      const flatLists = [];
      for (const folder of data.folders || []) {
        if (!folder.lists || folder.lists.length === 0) continue;
        const group = document.createElement('optgroup');
        group.label = folder.name;
        for (const l of folder.lists) {
          const opt = document.createElement('option');
          opt.value = l.id;
          opt.textContent = l.task_count != null ? `${l.name} (${l.task_count})` : l.name;
          group.appendChild(opt);
          flatLists.push(l);
        }
        el.listSelect.appendChild(group);
      }

      if ((data.folderlessLists || []).length > 0) {
        const group = document.createElement('optgroup');
        group.label = 'Klasörsüz Listeler';
        for (const l of data.folderlessLists) {
          const opt = document.createElement('option');
          opt.value = l.id;
          opt.textContent = l.task_count != null ? `${l.name} (${l.task_count})` : l.name;
          group.appendChild(opt);
          flatLists.push(l);
        }
        el.listSelect.appendChild(group);
      }

      state.lists = flatLists;
      el.listSelect.disabled = false;
      showBanner('');

      if (flatLists.length > 0) {
        const savedList = flatLists.find((l) => String(l.id) === String(state.selectedListId));
        const targetListId = savedList ? savedList.id : flatLists[0].id;
        el.listSelect.value = targetListId;
        state.selectedListId = targetListId;
        localStorage.setItem(STORAGE_KEYS.listId, targetListId);
        await loadTasks(targetListId, true);
      }
    } catch (err) {
      showBanner(`Listeler yüklenemedi: ${err.message}`, 'error');
    }
  }

  async function loadTasks(listId, autoFit = false) {
    if (!listId) return;
    if (state.demoMode) {
      applyTasksData(
        window.DEMO_CLICKUP_DATA.tasks,
        window.DEMO_CLICKUP_DATA.externalTasks,
        new Date().toISOString(),
        autoFit
      );
      return;
    }

    el.refreshBtn.disabled = true;
    showBanner('İterasyon görevleri ve bağımlılıklar ClickUp\'tan çekiliyor...', 'info');
    try {
      const data = await apiGet(`/api/clickup/lists/${encodeURIComponent(listId)}/tasks?subtasks=true`);
      applyTasksData(data.tasks || [], data.externalTasks || [], data.fetchedAt, autoFit);
      showBanner('');
    } catch (err) {
      showBanner(`Tasklar alınamadı: ${err.message}`, 'error');
    } finally {
      el.refreshBtn.disabled = false;
    }
  }

  function applyTasksData(tasks, externalTasks, fetchedAt, autoFit) {
    state.rawTasks = tasks;
    state.externalTasks = externalTasks;
    state.fetchedAt = fetchedAt;
    state.model = window.DependencyGraph.buildDependencyModel(tasks, externalTasks);

    if (state.selectedTaskId && !state.model.taskMap.has(state.selectedTaskId)) {
      state.selectedTaskId = null;
    }

    populateFilterOptions();
    updateKPIs();
    renderAll(autoFit);
  }

  function populateFilterOptions() {
    const model = state.model;
    if (!model) return;

    const prevStatus = el.statusFilter.value;
    const prevAssignee = el.assigneeFilter.value;

    const statuses = new Set();
    const assignees = new Map();

    for (const t of model.tasks) {
      if (t.status && t.status.status) statuses.add(t.status.status);
      for (const a of t.assignees || []) {
        assignees.set(String(a.id), a.username || a.email || `Kullanıcı ${a.id}`);
      }
    }

    el.statusFilter.innerHTML = '<option value="all">Tüm Durumlar</option>';
    for (const st of Array.from(statuses).sort()) {
      const opt = document.createElement('option');
      opt.value = st;
      opt.textContent = st.toUpperCase();
      el.statusFilter.appendChild(opt);
    }
    if (statuses.has(prevStatus)) el.statusFilter.value = prevStatus;

    el.assigneeFilter.innerHTML = '<option value="all">Tüm Sorumlular</option>';
    for (const [id, name] of Array.from(assignees.entries()).sort((a, b) => a[1].localeCompare(b[1]))) {
      const opt = document.createElement('option');
      opt.value = id;
      opt.textContent = name;
      el.assigneeFilter.appendChild(opt);
    }
    if (assignees.has(prevAssignee)) el.assigneeFilter.value = prevAssignee;
  }

  function updateKPIs() {
    const model = state.model;
    if (!model) return;

    const inListTasks = model.tasks.filter((t) => !t.isExternal);
    const withDeps = model.tasks.filter((t) => t.hasAnyDep);
    const blocked = model.tasks.filter((t) => t.isActivelyBlocked);
    const blockers = model.tasks.filter((t) => t.isActiveBlocker);
    const resolvedEdges = model.edges.filter((e) => e.isResolved);

    el.kpiTotal.textContent = inListTasks.length;
    el.kpiLastUpdated.textContent = `Güncellendi: ${formatTime(state.fetchedAt)}`;
    el.kpiWithDeps.textContent = withDeps.length;
    el.kpiEdgeCount.textContent = `${model.edges.length} bağlantı`;
    el.kpiBlocked.textContent = blocked.length;
    el.kpiBlockers.textContent = blockers.length;
    el.kpiResolved.textContent = resolvedEdges.length;

    if (model.cycleNodes.size > 0) {
      el.kpiCycles.textContent = model.cycleNodes.size;
      el.kpiCycleCard.classList.remove('hidden');
    } else {
      el.kpiCycleCard.classList.add('hidden');
      if (state.kpiFilter === 'cycles') state.kpiFilter = 'all';
    }

    el.kpiCards.forEach((card) => {
      card.classList.toggle('active-kpi', card.dataset.kpiFilter === state.kpiFilter);
    });
  }

  function getFilteredData() {
    if (!state.model) return { nodes: [], edges: [] };

    const q = el.searchInput.value.trim().toLowerCase();
    const statusVal = el.statusFilter.value;
    const assigneeVal = el.assigneeFilter.value;
    const onlyDeps = el.onlyDepsCheckbox.checked;
    const onlyActiveBlocked = el.onlyActiveBlockedCheckbox.checked;
    const hideCompleted = el.hideCompletedCheckbox.checked;

    const nodes = state.model.tasks.filter((t) => {
      if (onlyDeps && !t.hasAnyDep) return false;
      if (onlyActiveBlocked && !(t.isActivelyBlocked || t.isActiveBlocker)) return false;
      if (hideCompleted && t.isDone) return false;

      if (state.kpiFilter === 'withDeps' && !t.hasAnyDep) return false;
      if (state.kpiFilter === 'blocked' && !t.isActivelyBlocked) return false;
      if (state.kpiFilter === 'blockers' && !t.isActiveBlocker) return false;
      if (state.kpiFilter === 'cycles' && !t.isInCycle) return false;
      if (state.kpiFilter === 'resolved') {
        const hasResolvedEdge = state.model.edges.some(
          (e) => e.isResolved && (e.from === t.id || e.to === t.id)
        );
        if (!hasResolvedEdge) return false;
      }

      if (statusVal !== 'all') {
        const st = (t.status && t.status.status) || '';
        if (st !== statusVal) return false;
      }

      if (assigneeVal !== 'all') {
        const hasAssignee = (t.assignees || []).some((a) => String(a.id) === assigneeVal);
        if (!hasAssignee) return false;
      }

      if (q) {
        const hay = `${t.name} ${t.displayId} ${t.id}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });

    const nodeSet = new Set(nodes.map((n) => n.id));
    const edges = state.model.edges.filter((e) => nodeSet.has(e.from) && nodeSet.has(e.to));
    return { nodes, edges };
  }

  function renderAll(autoFit = false) {
    const { nodes, edges } = getFilteredData();

    // Graph View
    if (!state.model) {
      el.graphEmptyState.classList.remove('hidden');
    } else if (nodes.length === 0) {
      el.emptyStateTitle.textContent = 'Gösterilecek Bağımlılık Bulunamadı';
      el.emptyStateDesc.textContent =
        state.model.edges.length === 0
          ? 'Bu iterasyondaki tasklar arasında tanımlı bir bağımlılık yok. Tüm taskları görmek için "Sadece Bağımlılıklar" filtresini kapatabilirsiniz.'
          : 'Aktif filtrelerinize uyan task yok. Filtreleri sıfırlayarak tekrar kontrol edin.';
      el.emptyConnectBtn.classList.add('hidden');
      el.emptyDemoBtn.classList.add('hidden');
      el.graphEmptyState.classList.remove('hidden');
      el.graphEdges.innerHTML = '';
      el.graphNodes.innerHTML = '';
    } else {
      el.graphEmptyState.classList.add('hidden');
      graphRenderer.render({
        model: state.model,
        nodes,
        edges,
        selectedId: state.selectedTaskId,
        highlightCritical: el.criticalPathCheckbox.checked,
        autoFit,
      });
    }

    // Table View
    renderTable(nodes);
    renderInspector();
  }

  function renderTable(nodes) {
    if (!state.model || nodes.length === 0) {
      el.tableBody.innerHTML = '';
      el.tableEmptyState.classList.remove('hidden');
      return;
    }

    el.tableEmptyState.classList.add('hidden');

    // Sort by PO urgency: active blockers with largest downstream impact first, then actively blocked
    const sorted = [...nodes].sort((a, b) => {
      const score = (t) =>
        (t.isInCycle ? 1000 : 0) +
        (t.isActiveBlocker ? 200 + t.openDownstreamCount * 20 : 0) +
        (t.isActivelyBlocked ? 100 + t.openWaitingOnIds.length * 10 : 0) +
        t.blockingIds.length * 2;
      return score(b) - score(a);
    });

    el.tableBody.innerHTML = sorted
      .map((t) => {
        const stColor = (t.status && t.status.color) || '#64748b';
        const stName = (t.status && t.status.status) || 'OPEN';

        const assigneesHtml =
          (t.assignees || []).length > 0
            ? `<div class="avatar-row">${t.assignees
                .slice(0, 3)
                .map(
                  (a) =>
                    `<span class="avatar-pill" style="background:${escapeHtml(a.color || '#4f46e5')}" title="${escapeHtml(a.username || '')}">${escapeHtml(
                      a.initials || (a.username || '?').slice(0, 2).toUpperCase()
                    )}</span>`
                )
                .join('')}</div>`
            : '<span style="color:#94a3b8">—</span>';

        const renderChips = (ids) => {
          if (!ids || ids.length === 0) return '<span style="color:#94a3b8">—</span>';
          return `<div class="dep-chip-list">${ids
            .map((id) => {
              const target = state.model.taskMap.get(id);
              if (!target) return '';
              const cls = target.isDone ? 'chip-resolved' : 'chip-active';
              const icon = target.isDone ? ICONS.checkCircle(13) : ICONS.clock(13);
              return `<button class="dep-chip ${cls}" data-focus-task="${escapeHtml(target.id)}" title="${escapeHtml(target.name)}">
                ${icon} <span>${escapeHtml(target.displayId)}: ${escapeHtml(target.name)}</span>
              </button>`;
            })
            .join('')}</div>`;
        };

        const impactText =
          t.openDownstreamCount > 0 && !t.isDone
            ? `<strong style="color:var(--danger)">${t.openDownstreamCount} açık task</strong> etkileniyor`
            : t.downstreamCount > 0
            ? `<span style="color:var(--success)">${t.downstreamCount} task (çözüldü)</span>`
            : '<span style="color:var(--text-muted)">—</span>';

        return `<tr>
          <td>
            <div class="task-cell-title" data-focus-task="${escapeHtml(t.id)}">${escapeHtml(t.name)}</div>
            <div class="task-cell-id">${escapeHtml(t.displayId)}${t.isExternal ? ' · İterasyon Dışı' : ''}${t.isInCycle ? ` · ${ICONS.exclamationTriangle(12)} Döngü` : ''}</div>
          </td>
          <td>
            <span class="status-pill" style="background:${escapeHtml(stColor)}22;color:${escapeHtml(stColor)}">
              <span class="status-dot" style="background:${escapeHtml(stColor)}"></span>
              ${escapeHtml(stName)}
            </span>
          </td>
          <td>${assigneesHtml}</td>
          <td>${renderChips(t.waitingOnIds)}</td>
          <td>${renderChips(t.blockingIds)}</td>
          <td>${impactText}</td>
          <td>
            <a href="${escapeHtml(t.url || '#')}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary" style="height:28px;font-size:12px;text-decoration:none;">Aç ${ICONS.arrowTopRight(13)}</a>
          </td>
        </tr>`;
      })
      .join('');

    el.tableBody.querySelectorAll('[data-focus-task]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-focus-task');
        state.selectedTaskId = id;
        graphRenderer.setSelected(id);
        renderInspector();
      });
    });
  }

  function renderInspector() {
    if (!state.selectedTaskId || !state.model) {
      el.inspectorDrawer.classList.add('hidden');
      return;
    }

    const task = state.model.taskMap.get(state.selectedTaskId);
    if (!task) {
      el.inspectorDrawer.classList.add('hidden');
      return;
    }

    el.inspectorDrawer.classList.remove('hidden');
    el.inspectorId.textContent = task.displayId;
    el.inspectorExternalBadge.classList.toggle('hidden', !task.isExternal);

    const stColor = (task.status && task.status.color) || '#64748b';
    const stName = (task.status && task.status.status) || 'OPEN';
    const assigneeNames =
      (task.assignees || []).map((a) => a.username || a.email).filter(Boolean).join(', ') || 'Atanmamış';

    let calloutHtml = '';
    if (task.isInCycle) {
      calloutHtml = `<div class="impact-callout danger">${ICONS.exclamationTriangle(17)}<div><strong>Döngüsel Bağımlılık Tespit Edildi:</strong> Bu task bir bağımlılık döngüsünün parçası. İki veya daha fazla task birbirini bekliyor.</div></div>`;
    } else if (task.isActiveBlocker) {
      calloutHtml = `<div class="impact-callout warning">${ICONS.bolt(17)}<div><strong>Kritik Bloker:</strong> Bu task tamamlanmadığı için doğrudan <strong>${task.openBlockingIds.length}</strong>, zincirleme toplam <strong>${task.openDownstreamCount}</strong> açık task bekliyor.</div></div>`;
    } else if (task.isActivelyBlocked) {
      calloutHtml = `<div class="impact-callout danger">${ICONS.clock(17)}<div><strong>Bloklanmış Durumda:</strong> İlerleyebilmesi için henüz bitmemiş <strong>${task.openWaitingOnIds.length}</strong> önkoşul taskın tamamlanması gerekiyor.</div></div>`;
    } else if (task.isDone) {
      calloutHtml = `<div class="impact-callout success">${ICONS.checkCircle(17)}<div><strong>Tamamlandı:</strong> Bu task artık başka bir görevi bloklamıyor.</div></div>`;
    }

    const renderDepList = (ids, emptyMsg) => {
      if (!ids || ids.length === 0) {
        return `<p style="margin:0;font-size:12.5px;color:#94a3b8">${emptyMsg}</p>`;
      }
      return `<div class="inspector-dep-list">${ids
        .map((id) => {
          const target = state.model.taskMap.get(id);
          if (!target) return '';
          const c = (target.status && target.status.color) || '#64748b';
          const s = (target.status && target.status.status) || 'OPEN';
          return `<button class="inspector-dep-item" data-jump-id="${escapeHtml(target.id)}">
            <div>
              <div class="inspector-dep-name">${escapeHtml(target.name)}</div>
              <div class="inspector-dep-sub">${escapeHtml(target.displayId)}${target.isExternal ? ' · İterasyon Dışı' : ''}</div>
            </div>
            <span class="status-pill" style="background:${escapeHtml(c)}22;color:${escapeHtml(c)}">${escapeHtml(s)}</span>
          </button>`;
        })
        .join('')}</div>`;
    };

    el.inspectorBody.innerHTML = `
      <h3 class="inspector-title">${escapeHtml(task.name)}</h3>
      ${calloutHtml}
      <div class="inspector-meta-grid">
        <div class="meta-item">
          <label>Durum</label>
          <div><span class="status-pill" style="background:${escapeHtml(stColor)}22;color:${escapeHtml(stColor)}">${escapeHtml(stName)}</span></div>
        </div>
        <div class="meta-item">
          <label>Öncelik</label>
          <div>${escapeHtml((task.priority && task.priority.priority) ? task.priority.priority.toUpperCase() : 'Normal')}</div>
        </div>
        <div class="meta-item">
          <label>Sorumlu</label>
          <div>${escapeHtml(assigneeNames)}</div>
        </div>
        <div class="meta-item">
          <label>Bitiş Tarihi</label>
          <div>${formatDate(task.due_date)}</div>
        </div>
      </div>

      <a href="${escapeHtml(task.url || '#')}" target="_blank" rel="noopener noreferrer" class="btn btn-primary" style="text-decoration:none;width:100%;">
        ClickUp'ta Taskı Aç ${ICONS.arrowTopRight(15)}
      </a>

      <div class="inspector-section">
        <h4>Beklediği Tasklar / Önkoşullar (${task.waitingOnIds.length})</h4>
        ${renderDepList(task.waitingOnIds, 'Bu task herhangi bir önkoşul beklemiyor.')}
      </div>

      <div class="inspector-section">
        <h4>Blokladığı Tasklar (${task.blockingIds.length})</h4>
        ${renderDepList(task.blockingIds, 'Bu taskı bekleyen başka bir görev yok.')}
      </div>
    `;

    el.inspectorBody.querySelectorAll('[data-jump-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-jump-id');
        state.selectedTaskId = id;
        graphRenderer.setSelected(id);
        renderInspector();
      });
    });
  }

  // --- Demo Mode ---
  function activateDemoMode() {
    state.demoMode = true;
    el.demoBadge.classList.remove('hidden');
    closeModal();

    const demo = window.DEMO_CLICKUP_DATA;
    el.teamSelect.innerHTML = `<option value="${demo.team.id}">${demo.team.name}</option>`;
    el.spaceSelect.innerHTML = `<option value="${demo.space.id}">${demo.space.name}</option>`;
    el.listSelect.innerHTML = `<option value="${demo.list.id}">${demo.list.name}</option>`;
    el.teamSelect.disabled = true;
    el.spaceSelect.disabled = true;
    el.listSelect.disabled = true;
    el.refreshBtn.disabled = false;

    showBanner('Demo modu aktif — Gerçek verileriniz için sağ üstten "Bağlantı" butonuna tıklayıp ClickUp API Token girebilirsiniz.', 'info');
    applyTasksData(demo.tasks, demo.externalTasks, new Date().toISOString(), true);
  }

  // --- Modal Helpers ---
  function openModal() {
    el.tokenInput.value = state.token;
    el.modalError.classList.add('hidden');
    el.tokenModal.classList.remove('hidden');
    setTimeout(() => el.tokenInput.focus(), 50);
  }

  function closeModal() {
    el.tokenModal.classList.add('hidden');
  }

  // --- Event Listeners ---
  el.teamSelect.addEventListener('change', (e) => {
    state.selectedTeamId = e.target.value;
    localStorage.setItem(STORAGE_KEYS.teamId, state.selectedTeamId);
    loadSpaces(state.selectedTeamId);
  });

  el.spaceSelect.addEventListener('change', (e) => {
    state.selectedSpaceId = e.target.value;
    localStorage.setItem(STORAGE_KEYS.spaceId, state.selectedSpaceId);
    loadLists(state.selectedSpaceId);
  });

  el.listSelect.addEventListener('change', (e) => {
    state.selectedListId = e.target.value;
    localStorage.setItem(STORAGE_KEYS.listId, state.selectedListId);
    loadTasks(state.selectedListId, true);
  });

  el.refreshBtn.addEventListener('click', () => {
    if (state.demoMode) {
      loadTasks('demo-list', false);
    } else if (state.selectedListId) {
      loadTasks(state.selectedListId, false);
    }
  });

  el.autoRefreshCheckbox.addEventListener('change', () => {
    if (state.autoRefreshTimer) {
      clearInterval(state.autoRefreshTimer);
      state.autoRefreshTimer = null;
    }
    if (el.autoRefreshCheckbox.checked) {
      state.autoRefreshTimer = setInterval(() => {
        if (!state.demoMode && state.selectedListId) {
          loadTasks(state.selectedListId, false);
        }
      }, 60000);
    }
  });

  // View tabs
  [el.tabGraph, el.tabTable].forEach((tab) => {
    tab.addEventListener('click', () => {
      const view = tab.dataset.view;
      state.activeView = view;
      el.tabGraph.classList.toggle('active', view === 'graph');
      el.tabTable.classList.toggle('active', view === 'table');
      el.graphView.classList.toggle('active', view === 'graph');
      el.tableView.classList.toggle('active', view === 'table');
      if (view === 'graph') {
        requestAnimationFrame(() => graphRenderer.fitToView());
      }
    });
  });

  // KPI quick filters
  el.kpiCards.forEach((card) => {
    card.addEventListener('click', () => {
      const target = card.dataset.kpiFilter;
      state.kpiFilter = state.kpiFilter === target ? 'all' : target;
      if (state.kpiFilter === 'all') {
        el.onlyDepsCheckbox.checked = false;
      }
      updateKPIs();
      renderAll(false);
    });
  });

  // Filters
  [
    el.searchInput,
    el.statusFilter,
    el.assigneeFilter,
    el.onlyDepsCheckbox,
    el.onlyActiveBlockedCheckbox,
    el.hideCompletedCheckbox,
  ].forEach((input) => {
    input.addEventListener('input', () => renderAll(false));
    input.addEventListener('change', () => renderAll(false));
  });

  el.criticalPathCheckbox.addEventListener('change', () => {
    graphRenderer.setHighlightCritical(el.criticalPathCheckbox.checked);
  });

  // Graph controls
  el.zoomInBtn.addEventListener('click', () => graphRenderer.zoomIn());
  el.zoomOutBtn.addEventListener('click', () => graphRenderer.zoomOut());
  el.fitBtn.addEventListener('click', () => graphRenderer.fitToView());
  el.resetLayoutBtn.addEventListener('click', () => graphRenderer.resetLayout());

  el.closeInspectorBtn.addEventListener('click', () => {
    state.selectedTaskId = null;
    graphRenderer.setSelected(null);
    renderInspector();
  });

  // Modal events
  el.tokenSettingsBtn.addEventListener('click', openModal);

  if (el.themeToggleBtn) {
    el.themeToggleBtn.addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
      const next = current === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      localStorage.setItem(STORAGE_KEYS.theme, next);
    });
  }
  el.emptyConnectBtn.addEventListener('click', openModal);
  el.emptyDemoBtn.addEventListener('click', activateDemoMode);
  el.loadDemoBtn.addEventListener('click', activateDemoMode);
  el.closeModalBtn.addEventListener('click', closeModal);

  el.clearTokenBtn.addEventListener('click', () => {
    state.token = '';
    localStorage.removeItem(STORAGE_KEYS.token);
    el.tokenInput.value = '';
    el.modalError.classList.add('hidden');
  });

  el.saveTokenBtn.addEventListener('click', async () => {
    const val = el.tokenInput.value.trim();
    if (!val) {
      el.modalError.textContent = 'Lütfen geçerli bir ClickUp Personal API Token girin.';
      el.modalError.classList.remove('hidden');
      return;
    }

    el.saveTokenBtn.disabled = true;
    el.modalError.classList.add('hidden');
    state.token = val;
    state.demoMode = false;
    el.demoBadge.classList.add('hidden');

    try {
      await loadTeams();
      localStorage.setItem(STORAGE_KEYS.token, val);
      closeModal();
    } catch (err) {
      el.modalError.textContent = `ClickUp bağlantısı başarısız: ${err.message}`;
      el.modalError.classList.remove('hidden');
    } finally {
      el.saveTokenBtn.disabled = false;
    }
  });

  // Initialize on load
  if (state.token) {
    loadTeams().catch(() => {
      openModal();
    });
  } else {
    openModal();
  }
})();
