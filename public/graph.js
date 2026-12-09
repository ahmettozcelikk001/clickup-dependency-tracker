(function () {
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const CARD_W = 248;
  const CARD_H = 104;
  const COL_GAP = 105;
  const ROW_GAP = 32;

  const SVG_HERO_ICONS = {
    clock: 'M12 6v6h4.5m4.5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
    bolt: 'm3.75 13.5 10.5-11.25L12 10.5h8.25L9.75 21.75 12 13.5H3.75Z',
    checkCircle: 'M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  };

  function isTaskDone(task) {
    if (!task || !task.status) return false;
    const type = String(task.status.type || '').toLowerCase();
    if (type === 'closed' || type === 'done') return true;
    const name = String(task.status.status || '').toLowerCase().trim();
    return ['done', 'closed', 'complete', 'completed', 'tamamlandı', 'tamamlandi', 'bitti'].includes(name);
  }

  function buildDependencyModel(rawTasks, externalTasks) {
    const taskMap = new Map();
    const inListSet = new Set();

    for (const t of rawTasks || []) {
      const id = String(t.id);
      inListSet.add(id);
      taskMap.set(id, {
        ...t,
        id,
        displayId: t.custom_id || `#${id.slice(-6)}`,
        isDone: isTaskDone(t),
        isExternal: false,
      });
    }

    for (const ext of externalTasks || []) {
      const id = String(ext.id);
      if (!taskMap.has(id)) {
        taskMap.set(id, {
          ...ext,
          id,
          displayId: ext.custom_id || `#${id.slice(-6)}`,
          isDone: isTaskDone(ext),
          isExternal: true,
        });
      }
    }

    // Deduplicate directed edges: from (depends_on / blocker) -> to (task_id / waiting)
    const edgeMap = new Map();
    for (const t of rawTasks || []) {
      const deps = Array.isArray(t.dependencies) ? t.dependencies : [];
      for (const dep of deps) {
        const fromId = dep.depends_on ? String(dep.depends_on) : null;
        const toId = dep.task_id ? String(dep.task_id) : null;
        if (!fromId || !toId) continue;

        // Ensure placeholder node exists if an external task couldn't be fetched
        for (const missingId of [fromId, toId]) {
          if (!taskMap.has(missingId)) {
            taskMap.set(missingId, {
              id: missingId,
              displayId: `#${missingId.slice(-6)}`,
              name: `İterasyon Dışı Task (${missingId})`,
              status: { status: 'bilinmiyor', color: '#94a3b8', type: 'open' },
              priority: null,
              assignees: [],
              url: `https://app.clickup.com/t/${missingId}`,
              isDone: false,
              isExternal: true,
            });
          }
        }

        const key = `${fromId}->${toId}`;
        if (!edgeMap.has(key)) {
          const fromTask = taskMap.get(fromId);
          const toTask = taskMap.get(toId);
          edgeMap.set(key, {
            id: key,
            from: fromId,
            to: toId,
            isResolved: Boolean(fromTask && fromTask.isDone),
            isActiveBlocker: Boolean(fromTask && !fromTask.isDone && toTask && !toTask.isDone),
            isCycle: false,
            isCritical: false,
          });
        }
      }
    }

    const edges = Array.from(edgeMap.values());
    const outgoing = new Map(); // id -> [toId]
    const incoming = new Map(); // id -> [fromId]
    for (const id of taskMap.keys()) {
      outgoing.set(id, []);
      incoming.set(id, []);
    }
    for (const e of edges) {
      outgoing.get(e.from).push(e.to);
      incoming.get(e.to).push(e.from);
    }

    // Detect cycles via DFS
    const color = new Map(); // 0=unvisited, 1=visiting, 2=visited
    const cycleNodes = new Set();
    const cycleEdgeKeys = new Set();
    const stack = [];

    function dfs(u) {
      color.set(u, 1);
      stack.push(u);
      for (const v of outgoing.get(u) || []) {
        if (color.get(v) === 1) {
          cycleEdgeKeys.add(`${u}->${v}`);
          const idx = stack.indexOf(v);
          if (idx !== -1) {
            for (let i = idx; i < stack.length; i++) {
              cycleNodes.add(stack[i]);
              if (i + 1 < stack.length) {
                cycleEdgeKeys.add(`${stack[i]}->${stack[i + 1]}`);
              }
            }
          }
        } else if (!color.get(v)) {
          dfs(v);
        }
      }
      stack.pop();
      color.set(u, 2);
    }

    for (const id of taskMap.keys()) {
      if (!color.get(id)) dfs(id);
    }

    for (const e of edges) {
      if (cycleEdgeKeys.has(e.id)) e.isCycle = true;
    }

    // Compute transitive upstream & downstream sets for every task
    function getReachable(startId, adjMap) {
      const visited = new Set();
      const queue = [...(adjMap.get(startId) || [])];
      while (queue.length > 0) {
        const cur = queue.shift();
        if (cur === startId || visited.has(cur)) continue;
        visited.add(cur);
        for (const nxt of adjMap.get(cur) || []) {
          if (!visited.has(nxt)) queue.push(nxt);
        }
      }
      return visited;
    }

    const upstreamMap = new Map();
    const downstreamMap = new Map();
    for (const id of taskMap.keys()) {
      upstreamMap.set(id, getReachable(id, incoming));
      downstreamMap.set(id, getReachable(id, outgoing));
    }

    // Compute Critical Path (longest chain of unfinished tasks connected by edges, ignoring cycle edges)
    const activeNodes = Array.from(taskMap.values()).filter((t) => !t.isDone);
    const activeSet = new Set(activeNodes.map((t) => t.id));
    const memoDist = new Map();
    const memoNext = new Map();

    function longestFrom(u, visiting) {
      if (memoDist.has(u)) return memoDist.get(u);
      visiting.add(u);
      let bestLen = 1;
      let bestNext = null;
      for (const v of outgoing.get(u) || []) {
        if (!activeSet.has(v)) continue;
        if (cycleEdgeKeys.has(`${u}->${v}`) || visiting.has(v)) continue;
        const cand = 1 + longestFrom(v, visiting);
        if (cand > bestLen) {
          bestLen = cand;
          bestNext = v;
        }
      }
      visiting.delete(u);
      memoDist.set(u, bestLen);
      memoNext.set(u, bestNext);
      return bestLen;
    }

    let critStart = null;
    let critMaxLen = 0;
    for (const t of activeNodes) {
      const len = longestFrom(t.id, new Set());
      if (len > critMaxLen) {
        critMaxLen = len;
        critStart = t.id;
      }
    }

    const criticalNodes = new Set();
    const criticalEdges = new Set();
    if (critStart && critMaxLen >= 2) {
      let cur = critStart;
      while (cur) {
        criticalNodes.add(cur);
        const nxt = memoNext.get(cur);
        if (nxt) {
          criticalEdges.add(`${cur}->${nxt}`);
        }
        cur = nxt;
      }
    }

    for (const e of edges) {
      if (criticalEdges.has(e.id)) e.isCritical = true;
    }

    // Annotate each task with PO metrics
    for (const task of taskMap.values()) {
      const waitingOnIds = incoming.get(task.id) || [];
      const blockingIds = outgoing.get(task.id) || [];

      const openWaitingOn = waitingOnIds.filter((id) => {
        const t = taskMap.get(id);
        return t && !t.isDone;
      });
      const openBlocking = blockingIds.filter((id) => {
        const t = taskMap.get(id);
        return t && !t.isDone;
      });

      task.waitingOnIds = waitingOnIds;
      task.blockingIds = blockingIds;
      task.openWaitingOnIds = openWaitingOn;
      task.openBlockingIds = openBlocking;
      task.hasAnyDep = waitingOnIds.length > 0 || blockingIds.length > 0;
      task.isActivelyBlocked = !task.isDone && openWaitingOn.length > 0;
      task.isActiveBlocker = !task.isDone && openBlocking.length > 0;
      task.isInCycle = cycleNodes.has(task.id);
      task.isOnCriticalPath = criticalNodes.has(task.id);
      task.upstreamCount = upstreamMap.get(task.id).size;
      task.downstreamCount = downstreamMap.get(task.id).size;
      task.openDownstreamCount = Array.from(downstreamMap.get(task.id)).filter((id) => {
        const t = taskMap.get(id);
        return t && !t.isDone;
      }).length;
    }

    return {
      taskMap,
      tasks: Array.from(taskMap.values()),
      edges,
      outgoing,
      incoming,
      upstreamMap,
      downstreamMap,
      cycleNodes,
      criticalNodes,
      criticalEdges,
    };
  }

  // Topological layered layout for visible nodes & edges
  function computeLayout(nodes, edges) {
    const nodeIds = new Set(nodes.map((n) => n.id));
    const visEdges = edges.filter((e) => nodeIds.has(e.from) && nodeIds.has(e.to));

    const outAdj = new Map();
    const inAdj = new Map();
    for (const n of nodes) {
      outAdj.set(n.id, []);
      inAdj.set(n.id, []);
    }
    for (const e of visEdges) {
      outAdj.get(e.from).push(e.to);
      inAdj.get(e.to).push(e.from);
    }

    // Separate connected nodes vs isolated nodes
    const connected = nodes.filter(
      (n) => outAdj.get(n.id).length > 0 || inAdj.get(n.id).length > 0
    );
    const isolated = nodes.filter(
      (n) => outAdj.get(n.id).length === 0 && inAdj.get(n.id).length === 0
    );

    // Compute column (rank) via longest-path BFS/relaxation (cycle-safe)
    const rank = new Map();
    for (const n of connected) rank.set(n.id, 0);

    const maxIter = Math.max(1, connected.length);
    for (let iter = 0; iter < maxIter; iter++) {
      let changed = false;
      for (const e of visEdges) {
        if (e.isCycle) continue;
        const rFrom = rank.get(e.from) || 0;
        const rTo = rank.get(e.to) || 0;
        if (rFrom + 1 > rTo) {
          rank.set(e.to, rFrom + 1);
          changed = true;
        }
      }
      if (!changed) break;
    }

    // Group connected nodes into layers
    const layers = new Map();
    let maxRank = 0;
    for (const n of connected) {
      const r = rank.get(n.id) || 0;
      if (r > maxRank) maxRank = r;
      if (!layers.has(r)) layers.set(r, []);
      layers.get(r).push(n);
    }

    // Order within each layer using barycenter heuristic to minimize edge crossings
    const orderIndex = new Map();
    for (let r = 0; r <= maxRank; r++) {
      const layer = layers.get(r) || [];
      if (r === 0) {
        layer.sort((a, b) => (b.openDownstreamCount - a.openDownstreamCount) || a.name.localeCompare(b.name));
      } else {
        layer.sort((a, b) => {
          const avg = (node) => {
            const parents = inAdj.get(node.id) || [];
            if (parents.length === 0) return 0;
            const sum = parents.reduce((acc, pid) => acc + (orderIndex.get(pid) ?? 0), 0);
            return sum / parents.length;
          };
          return avg(a) - avg(b);
        });
      }
      layer.forEach((n, idx) => orderIndex.set(n.id, idx));
    }

    const positions = new Map();
    let maxConnectedHeight = 0;

    for (let r = 0; r <= maxRank; r++) {
      const layer = layers.get(r) || [];
      const colHeight = layer.length * CARD_H + Math.max(0, layer.length - 1) * ROW_GAP;
      if (colHeight > maxConnectedHeight) maxConnectedHeight = colHeight;
    }

    const startX = 48;
    const startY = 48;

    for (let r = 0; r <= maxRank; r++) {
      const layer = layers.get(r) || [];
      const colHeight = layer.length * CARD_H + Math.max(0, layer.length - 1) * ROW_GAP;
      const offsetY = startY + Math.max(0, (maxConnectedHeight - colHeight) / 2);

      layer.forEach((n, idx) => {
        positions.set(n.id, {
          x: startX + r * (CARD_W + COL_GAP),
          y: offsetY + idx * (CARD_H + ROW_GAP),
        });
      });
    }

    // Place isolated nodes neatly below connected graph
    if (isolated.length > 0) {
      const cols = Math.max(3, Math.min(5, Math.ceil(Math.sqrt(isolated.length))));
      const baseY = connected.length > 0 ? startY + maxConnectedHeight + 70 : startY;
      isolated.forEach((n, idx) => {
        const c = idx % cols;
        const row = Math.floor(idx / cols);
        positions.set(n.id, {
          x: startX + c * (CARD_W + 28),
          y: baseY + row * (CARD_H + 24),
        });
      });
    }

    return positions;
  }

  function svgEl(tag, attrs = {}) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v !== undefined && v !== null) el.setAttribute(k, String(v));
    }
    return el;
  }

  function wrapLines(text, maxChars, maxLines) {
    const words = String(text || '').split(/\s+/);
    const lines = [];
    let current = '';
    for (const w of words) {
      const test = current ? `${current} ${w}` : w;
      if (test.length <= maxChars) {
        current = test;
      } else {
        if (current) lines.push(current);
        current = w.length > maxChars ? `${w.slice(0, maxChars - 1)}…` : w;
        if (lines.length === maxLines - 1) break;
      }
    }
    if (current && lines.length < maxLines) lines.push(current);
    if (lines.length === maxLines) {
      const joined = words.join(' ');
      if (joined.length > lines.join(' ').length) {
        const last = lines[maxLines - 1];
        lines[maxLines - 1] = last.length >= maxChars - 1 ? `${last.slice(0, maxChars - 2)}…` : `${last}…`;
      }
    }
    return lines;
  }

  class DependencyGraphRenderer {
    constructor({ wrapper, svg, viewport, edgesGroup, nodesGroup, onSelectNode }) {
      this.wrapper = wrapper;
      this.svg = svg;
      this.viewport = viewport;
      this.edgesGroup = edgesGroup;
      this.nodesGroup = nodesGroup;
      this.onSelectNode = onSelectNode;

      this.scale = 1;
      this.tx = 0;
      this.ty = 0;
      this.positions = new Map();
      this.manualOffsets = new Map();
      this.currentNodes = [];
      this.currentEdges = [];
      this.model = null;
      this.selectedId = null;
      this.highlightCritical = false;

      this._setupInteractions();
    }

    _setupInteractions() {
      let isPanning = false;
      let panStartX = 0;
      let panStartY = 0;
      let panInitTx = 0;
      let panInitTy = 0;

      this.wrapper.addEventListener('mousedown', (e) => {
        if (e.target.closest('.graph-node') || e.target.closest('.graph-controls')) return;
        isPanning = true;
        panStartX = e.clientX;
        panStartY = e.clientY;
        panInitTx = this.tx;
        panInitTy = this.ty;
        this.wrapper.classList.add('grabbing');
      });

      window.addEventListener('mousemove', (e) => {
        if (!isPanning) return;
        this.tx = panInitTx + (e.clientX - panStartX);
        this.ty = panInitTy + (e.clientY - panStartY);
        this._applyTransform();
      });

      window.addEventListener('mouseup', () => {
        if (!isPanning) return;
        isPanning = false;
        this.wrapper.classList.remove('grabbing');
      });

      // Click empty background to deselect
      this.svg.addEventListener('click', (e) => {
        if (!e.target.closest('.graph-node')) {
          this.setSelected(null);
          if (this.onSelectNode) this.onSelectNode(null);
        }
      });

      // Wheel zoom around cursor
      this.wrapper.addEventListener(
        'wheel',
        (e) => {
          e.preventDefault();
          const rect = this.wrapper.getBoundingClientRect();
          const mouseX = e.clientX - rect.left;
          const mouseY = e.clientY - rect.top;
          const factor = e.deltaY < 0 ? 1.1 : 0.9;
          this._zoomAt(factor, mouseX, mouseY);
        },
        { passive: false }
      );
    }

    _zoomAt(factor, cx, cy) {
      const nextScale = Math.min(2.2, Math.max(0.28, this.scale * factor));
      const ratio = nextScale / this.scale;
      this.tx = cx - (cx - this.tx) * ratio;
      this.ty = cy - (cy - this.ty) * ratio;
      this.scale = nextScale;
      this._applyTransform();
    }

    zoomIn() {
      const rect = this.wrapper.getBoundingClientRect();
      this._zoomAt(1.2, rect.width / 2, rect.height / 2);
    }

    zoomOut() {
      const rect = this.wrapper.getBoundingClientRect();
      this._zoomAt(0.82, rect.width / 2, rect.height / 2);
    }

    resetLayout() {
      this.manualOffsets.clear();
      if (this.currentNodes.length > 0) {
        this.positions = computeLayout(this.currentNodes, this.currentEdges);
        this._draw();
        this.fitToView();
      }
    }

    _applyTransform() {
      this.viewport.setAttribute('transform', `translate(${this.tx}, ${this.ty}) scale(${this.scale})`);
    }

    fitToView() {
      if (this.positions.size === 0) return;
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const pos of this.positions.values()) {
        if (pos.x < minX) minX = pos.x;
        if (pos.y < minY) minY = pos.y;
        if (pos.x + CARD_W > maxX) maxX = pos.x + CARD_W;
        if (pos.y + CARD_H > maxY) maxY = pos.y + CARD_H;
      }

      const rect = this.wrapper.getBoundingClientRect();
      const vw = Math.max(300, rect.width - 48);
      const vh = Math.max(240, rect.height - 72);
      const gw = Math.max(1, maxX - minX);
      const gh = Math.max(1, maxY - minY);

      this.scale = Math.min(1.15, Math.max(0.32, Math.min(vw / gw, vh / gh)));
      this.tx = (rect.width - gw * this.scale) / 2 - minX * this.scale;
      this.ty = (rect.height - gh * this.scale) / 2 - minY * this.scale;
      this._applyTransform();
    }

    render({ model, nodes, edges, selectedId, highlightCritical, autoFit = false }) {
      this.model = model;
      this.currentNodes = nodes;
      this.currentEdges = edges;
      this.selectedId = selectedId;
      this.highlightCritical = highlightCritical;

      const basePositions = computeLayout(nodes, edges);
      this.positions = new Map();
      for (const [id, pos] of basePositions.entries()) {
        const manual = this.manualOffsets.get(id);
        this.positions.set(id, manual ? { x: manual.x, y: manual.y } : pos);
      }

      this._draw();
      if (autoFit) {
        requestAnimationFrame(() => this.fitToView());
      }
    }

    setSelected(id) {
      this.selectedId = id;
      this._updateHighlightClasses();
    }

    setHighlightCritical(flag) {
      this.highlightCritical = flag;
      this._draw();
    }

    _edgePath(fromPos, toPos) {
      const x1 = fromPos.x + CARD_W;
      const y1 = fromPos.y + CARD_H / 2;
      const x2 = toPos.x;
      const y2 = toPos.y + CARD_H / 2;

      const dx = x2 - x1;
      if (dx >= 24) {
        const c = Math.min(120, Math.max(40, dx * 0.48));
        return `M ${x1} ${y1} C ${x1 + c} ${y1}, ${x2 - c} ${y2}, ${x2} ${y2}`;
      }
      // Curved wrap-around if target is to the left of source (or cycle/manual drag)
      const curveOffset = Math.max(60, Math.abs(dx) * 0.35);
      const midY = y1 <= y2 ? Math.min(y1, y2) - 70 : Math.max(y1, y2) + 70;
      return `M ${x1} ${y1} C ${x1 + curveOffset} ${midY}, ${x2 - curveOffset} ${midY}, ${x2} ${y2}`;
    }

    _drawEdges() {
      this.edgesGroup.innerHTML = '';
      for (const e of this.currentEdges) {
        const pFrom = this.positions.get(e.from);
        const pTo = this.positions.get(e.to);
        if (!pFrom || !pTo) continue;

        let cls = 'dep-edge ';
        let marker = 'url(#arrow-active)';
        if (e.isCycle) {
          cls += 'edge-cycle';
          marker = 'url(#arrow-cycle)';
        } else if (this.highlightCritical && e.isCritical) {
          cls += 'edge-critical';
          marker = 'url(#arrow-critical)';
        } else if (e.isResolved) {
          cls += 'edge-resolved';
          marker = 'url(#arrow-resolved)';
        } else {
          cls += 'edge-active';
          marker = 'url(#arrow-active)';
        }

        const path = svgEl('path', {
          d: this._edgePath(pFrom, pTo),
          class: cls,
          'marker-end': marker,
          'data-from': e.from,
          'data-to': e.to,
          'data-edge-id': e.id,
        });
        this.edgesGroup.appendChild(path);
      }
    }

    _draw() {
      this._drawEdges();
      this.nodesGroup.innerHTML = '';

      for (const task of this.currentNodes) {
        const pos = this.positions.get(task.id);
        if (!pos) continue;

        const classes = ['graph-node'];
        if (task.isDone) classes.push('is-done');
        if (task.isExternal) classes.push('is-external');
        if (task.isInCycle) classes.push('is-cycle');
        else if (this.highlightCritical && task.isOnCriticalPath) classes.push('is-critical');
        else if (task.isActiveBlocker) classes.push('is-blocker');
        else if (task.isActivelyBlocked) classes.push('is-blocked');

        const g = svgEl('g', {
          class: classes.join(' '),
          transform: `translate(${pos.x}, ${pos.y})`,
          'data-node-id': task.id,
        });

        // Main card rect
        g.appendChild(
          svgEl('rect', {
            class: 'node-card-bg',
            width: CARD_W,
            height: CARD_H,
            rx: 10,
            ry: 10,
          })
        );

        // Left status accent strip
        const statusColor = (task.status && task.status.color) || '#64748b';
        g.appendChild(
          svgEl('rect', {
            x: 0,
            y: 0,
            width: 6,
            height: CARD_H,
            rx: 3,
            fill: statusColor,
          })
        );

        // Top row: ID + Status pill
        const idText = svgEl('text', {
          class: 'node-id-text',
          x: 14,
          y: 20,
        });
        idText.textContent = task.isExternal ? `${task.displayId} · DIŞ` : task.displayId;
        g.appendChild(idText);

        const statusLabel = String((task.status && task.status.status) || 'OPEN').slice(0, 14);
        const pillW = Math.min(108, Math.max(48, statusLabel.length * 6.5 + 14));
        g.appendChild(
          svgEl('rect', {
            x: CARD_W - pillW - 10,
            y: 9,
            width: pillW,
            height: 18,
            rx: 5,
            fill: statusColor,
            opacity: 0.16,
          })
        );
        const stText = svgEl('text', {
          class: 'node-status-text',
          x: CARD_W - pillW / 2 - 10,
          y: 21,
          'text-anchor': 'middle',
          fill: statusColor,
        });
        stText.textContent = statusLabel;
        g.appendChild(stText);

        // Title (up to 2 wrapped lines)
        const lines = wrapLines(task.name, 31, 2);
        lines.forEach((line, idx) => {
          const tEl = svgEl('text', {
            class: 'node-title-text',
            x: 14,
            y: 44 + idx * 17,
          });
          tEl.textContent = line;
          g.appendChild(tEl);
        });

        // Bottom row: Assignee avatar + Dependency badges
        const assignee = task.assignees && task.assignees[0];
        if (assignee) {
          const avColor = assignee.color || '#4f46e5';
          const initials =
            assignee.initials ||
            String(assignee.username || '?')
              .split(/\s+/)
              .map((p) => p[0])
              .join('')
              .slice(0, 2)
              .toUpperCase();

          g.appendChild(
            svgEl('circle', {
              cx: 23,
              cy: CARD_H - 16,
              r: 10,
              fill: avColor,
            })
          );
          const avText = svgEl('text', {
            x: 23,
            y: CARD_H - 12.5,
            'text-anchor': 'middle',
            fill: '#ffffff',
            'font-size': 9,
            'font-weight': 700,
          });
          avText.textContent = initials;
          g.appendChild(avText);
        }

        // Blocker / Waiting summary on bottom right (Heroicons + text)
        const badges = [];
        if (task.openWaitingOnIds.length > 0 && !task.isDone) {
          badges.push({ text: `${task.openWaitingOnIds.length} bekliyor`, color: '#e11d48', icon: SVG_HERO_ICONS.clock });
        }
        if (task.openBlockingIds.length > 0 && !task.isDone) {
          badges.push({ text: `${task.openBlockingIds.length} blokluyor`, color: '#d97706', icon: SVG_HERO_ICONS.bolt });
        } else if (task.isDone && task.blockingIds.length > 0) {
          badges.push({ text: `${task.blockingIds.length} çözüldü`, color: '#059669', icon: SVG_HERO_ICONS.checkCircle });
        }

        if (badges.length > 0) {
          let cursorRight = CARD_W - 12;
          for (let i = badges.length - 1; i >= 0; i--) {
            const b = badges[i];
            const metaEl = svgEl('text', {
              class: 'node-meta-text',
              x: cursorRight,
              y: CARD_H - 12,
              'text-anchor': 'end',
              fill: b.color,
            });
            metaEl.textContent = b.text;
            g.appendChild(metaEl);

            const approxTextW = b.text.length * 5.8 + 2;
            const iconX = cursorRight - approxTextW - 14;
            const iconY = CARD_H - 22;
            const iconG = svgEl('g', {
              transform: `translate(${iconX}, ${iconY}) scale(0.54)`,
            });
            iconG.appendChild(
              svgEl('path', {
                d: b.icon,
                fill: 'none',
                stroke: b.color,
                'stroke-width': 2.4,
                'stroke-linecap': 'round',
                'stroke-linejoin': 'round',
              })
            );
            g.appendChild(iconG);

            cursorRight = iconX - 8;
          }
        }

        // Node drag + click handler
        this._attachNodeEvents(g, task.id);
        this.nodesGroup.appendChild(g);
      }

      this._updateHighlightClasses();
    }

    _attachNodeEvents(g, taskId) {
      let dragging = false;
      let moved = false;
      let startClientX = 0;
      let startClientY = 0;
      let initPos = null;

      g.addEventListener('mousedown', (e) => {
        e.stopPropagation();
        dragging = true;
        moved = false;
        startClientX = e.clientX;
        startClientY = e.clientY;
        initPos = { ...this.positions.get(taskId) };

        const onMove = (ev) => {
          if (!dragging) return;
          const dx = (ev.clientX - startClientX) / this.scale;
          const dy = (ev.clientY - startClientY) / this.scale;
          if (Math.abs(dx) > 4 || Math.abs(dy) > 4) moved = true;
          if (!moved) return;

          const newPos = { x: initPos.x + dx, y: initPos.y + dy };
          this.positions.set(taskId, newPos);
          this.manualOffsets.set(taskId, newPos);
          g.setAttribute('transform', `translate(${newPos.x}, ${newPos.y})`);
          this._drawEdges();
          this._updateHighlightClasses();
        };

        const onUp = () => {
          dragging = false;
          window.removeEventListener('mousemove', onMove);
          window.removeEventListener('mouseup', onUp);
        };

        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
      });

      g.addEventListener('click', (e) => {
        e.stopPropagation();
        if (moved) return;
        this.setSelected(taskId);
        if (this.onSelectNode) this.onSelectNode(taskId);
      });
    }

    _updateHighlightClasses() {
      const nodeEls = this.nodesGroup.querySelectorAll('.graph-node');
      const edgeEls = this.edgesGroup.querySelectorAll('.dep-edge');

      if (!this.selectedId || !this.model) {
        nodeEls.forEach((el) => el.classList.remove('selected', 'dimmed'));
        edgeEls.forEach((el) => el.classList.remove('highlighted', 'dimmed'));
        return;
      }

      const up = this.model.upstreamMap.get(this.selectedId) || new Set();
      const down = this.model.downstreamMap.get(this.selectedId) || new Set();
      const related = new Set([this.selectedId, ...up, ...down]);

      nodeEls.forEach((el) => {
        const id = el.getAttribute('data-node-id');
        el.classList.toggle('selected', id === this.selectedId);
        el.classList.toggle('dimmed', !related.has(id));
      });

      edgeEls.forEach((el) => {
        const from = el.getAttribute('data-from');
        const to = el.getAttribute('data-to');
        const inChain = related.has(from) && related.has(to);
        el.classList.toggle('highlighted', inChain);
        el.classList.toggle('dimmed', !inChain);
      });
    }
  }

  window.DependencyGraph = {
    buildDependencyModel,
    DependencyGraphRenderer,
  };
})();
