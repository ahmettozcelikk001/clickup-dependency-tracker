const CLICKUP_API = 'https://api.clickup.com/api/v2';

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

async function clickupGet(endpoint, token) {
  const response = await fetch(`${CLICKUP_API}${endpoint}`, {
    method: 'GET',
    headers: {
      Authorization: token,
      'Content-Type': 'application/json',
    },
  });

  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }

  if (!response.ok) {
    const errMessage =
      (data && (data.err || data.error || data.message)) ||
      `ClickUp API hatasi (${response.status})`;
    const error = new Error(errMessage);
    error.status = response.status;
    error.details = data;
    throw error;
  }

  return data;
}

async function handleApiRequest(req, res, pathname, searchParams) {
  // Strictly read-only proxy: reject any non-GET method
  if (req.method !== 'GET') {
    return sendJson(res, 405, {
      error: 'Bu uygulama salt okunurdur. Sadece GET isteklerine izin verilir.',
    });
  }

  if (pathname === '/api/health') {
    return sendJson(res, 200, { ok: true, readOnly: true, time: new Date().toISOString() });
  }

  const token = (req.headers['x-clickup-token'] || '').toString().trim();
  if (!token) {
    return sendJson(res, 401, {
      error: 'ClickUp API Token eksik. Lutfen ayarlardan Personal API Token girin.',
    });
  }

  try {
    // 1. Authorized user & workspaces (teams)
    if (pathname === '/api/clickup/teams') {
      const data = await clickupGet('/team', token);
      return sendJson(res, 200, { teams: data.teams || [] });
    }

    // 2. Spaces in a workspace
    const spacesMatch = pathname.match(/^\/api\/clickup\/teams\/([^/]+)\/spaces$/);
    if (spacesMatch) {
      const teamId = encodeURIComponent(spacesMatch[1]);
      const data = await clickupGet(`/team/${teamId}/space?archived=false`, token);
      return sendJson(res, 200, { spaces: data.spaces || [] });
    }

    // 3. Folders (with their lists) + folderless lists in a space
    const listsMatch = pathname.match(/^\/api\/clickup\/spaces\/([^/]+)\/lists$/);
    if (listsMatch) {
      const spaceId = encodeURIComponent(listsMatch[1]);
      const [foldersData, folderlessData] = await Promise.all([
        clickupGet(`/space/${spaceId}/folder?archived=false`, token),
        clickupGet(`/space/${spaceId}/list?archived=false`, token),
      ]);

      const folders = (foldersData.folders || []).map((f) => ({
        id: f.id,
        name: f.name,
        lists: (f.lists || []).map((l) => ({
          id: l.id,
          name: l.name,
          task_count: l.task_count,
          folderName: f.name,
        })),
      }));

      const folderlessLists = (folderlessData.lists || []).map((l) => ({
        id: l.id,
        name: l.name,
        task_count: l.task_count,
        folderName: null,
      }));

      return sendJson(res, 200, { folders, folderlessLists });
    }

    // 4. All tasks in a list (paginated) + external dependency metadata
    const tasksMatch = pathname.match(/^\/api\/clickup\/lists\/([^/]+)\/tasks$/);
    if (tasksMatch) {
      const listId = encodeURIComponent(tasksMatch[1]);
      const includeSubtasks = searchParams.get('subtasks') !== 'false';

      const allTasks = [];
      let page = 0;
      const MAX_PAGES = 10;

      while (page < MAX_PAGES) {
        const query = `subtasks=${includeSubtasks ? 'true' : 'false'}&include_closed=true&page=${page}`;
        const pageData = await clickupGet(`/list/${listId}/task?${query}`, token);
        const tasks = pageData.tasks || [];
        allTasks.push(...tasks);
        if (pageData.last_page === true || tasks.length < 100) {
          break;
        }
        page += 1;
      }

      // Find any dependency IDs pointing outside this list
      const inListIds = new Set(allTasks.map((t) => String(t.id)));
      const externalIds = new Set();

      for (const task of allTasks) {
        const deps = Array.isArray(task.dependencies) ? task.dependencies : [];
        for (const dep of deps) {
          if (dep.task_id && !inListIds.has(String(dep.task_id))) {
            externalIds.add(String(dep.task_id));
          }
          if (dep.depends_on && !inListIds.has(String(dep.depends_on))) {
            externalIds.add(String(dep.depends_on));
          }
        }
      }

      // Fetch up to 25 external tasks for rich context (read-only)
      const externalTasks = [];
      const externalIdList = Array.from(externalIds).slice(0, 25);
      if (externalIdList.length > 0) {
        const results = await Promise.allSettled(
          externalIdList.map((id) => clickupGet(`/task/${encodeURIComponent(id)}`, token))
        );
        for (const r of results) {
          if (r.status === 'fulfilled' && r.value && r.value.id) {
            externalTasks.push(r.value);
          }
        }
      }

      return sendJson(res, 200, {
        tasks: allTasks,
        externalTasks,
        fetchedAt: new Date().toISOString(),
      });
    }

    return sendJson(res, 404, { error: 'Gecersiz API yolu.' });
  } catch (err) {
    const status = err.status || 502;
    return sendJson(res, status, {
      error: err.message || 'ClickUp API baglanti hatasi.',
    });
  }
}

module.exports = { handleApiRequest };
