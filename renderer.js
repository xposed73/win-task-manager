const state = {
	processes: [],
	services: [],
	activeTab: 'processes',
	search: '',
	serviceFilter: 'all',
	autoTimer: null,
	sort: {
		processes: { key: 'imageName', dir: 'asc' },
		services: { key: 'name', dir: 'asc' },
	},
};

function $(sel) { return document.querySelector(sel); }
function createEl(tag, opts = {}) {
	const el = document.createElement(tag);
	if (opts.className) el.className = opts.className;
	if (opts.text) el.textContent = opts.text;
	if (opts.html) el.innerHTML = opts.html;
	if (opts.attrs) Object.entries(opts.attrs).forEach(([k,v]) => el.setAttribute(k, v));
	return el;
}

function nowString() {
	const d = new Date();
	return d.toLocaleTimeString();
}

function setLastRefresh() {
	const el = $('#lastRefresh');
	if (el) el.textContent = nowString();
}

function parseMemToNumber(mem) {
	// "12,345 K" => 12345
	if (!mem) return 0;
	const m = String(mem).replace(/[^0-9]/g, '');
	return Number(m || 0);
}

function compareValues(a, b, dir, numeric = false) {
	let res;
	if (numeric) {
		res = (Number(a) || 0) - (Number(b) || 0);
	} else {
		const as = (a ?? '').toString().toLowerCase();
		const bs = (b ?? '').toString().toLowerCase();
		res = as < bs ? -1 : as > bs ? 1 : 0;
	}
	return dir === 'asc' ? res : -res;
}

function applySortIndicators(scope, key, dir) {
	const thead = scope.querySelector('thead');
	if (!thead) return;
	thead.querySelectorAll('th').forEach(th => th.classList.remove('sort-asc', 'sort-desc'));
	const th = thead.querySelector(`th.sortable[data-key="${key}"]`);
	if (!th) return;
	th.classList.add(dir === 'asc' ? 'sort-asc' : 'sort-desc');
}

async function loadProcesses() {
	$('#processLoading')?.classList.remove('hidden');
	$('#processEmpty')?.classList.add('hidden');
	try {
		const data = await window.api.getProcesses();
		state.processes = data;
		renderProcesses();
		setLastRefresh();
	} catch (e) {
		alert(`Failed to load processes: ${e.message || e}`);
	} finally {
		$('#processLoading')?.classList.add('hidden');
	}
}

async function loadServices() {
	$('#serviceLoading')?.classList.remove('hidden');
	$('#serviceEmpty')?.classList.add('hidden');
	try {
		const data = await window.api.getServices();
		state.services = data;
		renderServices();
		setLastRefresh();
	} catch (e) {
		alert(`Failed to load services: ${e.message || e}`);
	} finally {
		$('#serviceLoading')?.classList.add('hidden');
	}
}

function renderProcesses() {
	const tbody = $('#processTableBody');
	tbody.innerHTML = '';
	const term = state.search.trim().toLowerCase();
	let rows = state.processes.filter(p => !term || (p.imageName || '').toLowerCase().includes(term));

	const { key, dir } = state.sort.processes;
	rows = rows.slice().sort((a, b) => {
		if (key === 'pid') return compareValues(Number(a.pid), Number(b.pid), dir, true);
		if (key === 'memUsage') return compareValues(parseMemToNumber(a.memUsage), parseMemToNumber(b.memUsage), dir, true);
		return compareValues(a[key], b[key], dir, false);
	});

	$('#processCount').textContent = String(rows.length);
	if (rows.length === 0) $('#processEmpty')?.classList.remove('hidden'); else $('#processEmpty')?.classList.add('hidden');

	rows.forEach(p => {
		const tr = document.createElement('tr');
		const killBtn = createEl('button', { className: 'btn btn-secondary', text: 'Kill' });
		killBtn.addEventListener('click', async () => {
			if (!confirm(`Kill process ${p.imageName} (PID ${p.pid})?`)) return;
			try {
				await window.api.killProcess(p.pid);
				await loadProcesses();
			} catch (e) {
				alert(e.message || e);
			}
		});
		tr.innerHTML = `
			<td>${p.imageName}</td>
			<td>${p.pid}</td>
			<td>${p.sessionName}</td>
			<td>${p.memUsage}</td>
		`;
		const actionTd = document.createElement('td');
		actionTd.appendChild(killBtn);
		tr.appendChild(actionTd);
		tbody.appendChild(tr);
	});

	applySortIndicators($('#processes'), key, dir);
}

function renderServices() {
	const tbody = $('#serviceTableBody');
	tbody.innerHTML = '';
	const filter = state.serviceFilter;
	let items = state.services
		.filter(s => filter === 'all' ? true : (s.status || '').toLowerCase() === filter);

	const { key, dir } = state.sort.services;
	items = items.slice().sort((a, b) => compareValues(a[key], b[key], dir, false));

	$('#serviceCount').textContent = String(items.length);
	if (items.length === 0) $('#serviceEmpty')?.classList.remove('hidden'); else $('#serviceEmpty')?.classList.add('hidden');
	items.forEach(s => {
		const tr = document.createElement('tr');
		const statusLower = (s.status || '').toLowerCase();
		const badge = `<span class="status ${statusLower === 'running' ? 'running' : 'stopped'}">${s.status}</span>`;
		const actionBtn = createEl('button', { className: `btn ${statusLower === 'running' ? 'btn-danger' : 'btn-primary'}`, text: statusLower === 'running' ? 'Stop' : 'Start' });
		actionBtn.addEventListener('click', async () => {
			const op = statusLower === 'running' ? 'stop' : 'start';
			try {
				await window.api.serviceAction({ name: s.name, op });
				await loadServices();
			} catch (e) {
				alert((e && e.message) || 'Operation failed. May require Administrator privileges.');
			}
		});
		tr.innerHTML = `
			<td>${s.name}</td>
			<td>${badge}</td>
		`;
		const actionTd = document.createElement('td');
		actionTd.appendChild(actionBtn);
		tr.appendChild(actionTd);
		tbody.appendChild(tr);
	});

	applySortIndicators($('#services'), key, dir);
}

function setupTabs() {
	document.querySelectorAll('.tab').forEach(btn => {
		btn.addEventListener('click', () => {
			document.querySelectorAll('.tab').forEach(b => b.classList.remove('active'));
			document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
			btn.classList.add('active');
			document.getElementById(btn.dataset.tab).classList.add('active');
			state.activeTab = btn.dataset.tab;
		});
	});
}

function setupSearch() {
	const input = $('#searchInput');
	input.addEventListener('input', (e) => {
		state.search = e.target.value;
		renderProcesses();
	});
}

function setupServiceFilter() {
	const sel = $('#serviceFilter');
	if (!sel) return;
	sel.addEventListener('change', (e) => {
		state.serviceFilter = e.target.value;
		renderServices();
	});
}

function setupSorting() {
	// Processes table
	document.querySelectorAll('#processes thead th.sortable').forEach(th => {
		th.addEventListener('click', () => {
			const key = th.getAttribute('data-key');
			const curr = state.sort.processes;
			const dir = curr.key === key && curr.dir === 'asc' ? 'desc' : 'asc';
			state.sort.processes = { key, dir };
			renderProcesses();
		});
	});
	// Services table
	document.querySelectorAll('#services thead th.sortable').forEach(th => {
		th.addEventListener('click', () => {
			const key = th.getAttribute('data-key');
			const curr = state.sort.services;
			const dir = curr.key === key && curr.dir === 'asc' ? 'desc' : 'asc';
			state.sort.services = { key, dir };
			renderServices();
		});
	});
}

function setupRefresh() {
	$('#refreshBtn').addEventListener('click', () => {
		refreshAll();
	});
}

async function refreshAll() {
	if (state.activeTab === 'processes') {
		await loadProcesses();
		await loadServices();
	} else {
		await loadServices();
		await loadProcesses();
	}
}

function setupAutoRefresh() {
	if (state.autoTimer) clearInterval(state.autoTimer);
	state.autoTimer = setInterval(() => {
		if (state.activeTab === 'processes') {
			loadProcesses();
		} else {
			loadServices();
		}
	}, 10000);
}

window.addEventListener('DOMContentLoaded', async () => {
	setupTabs();
	setupSearch();
	setupServiceFilter();
	setupSorting();
	setupRefresh();
	setupAutoRefresh();
	await refreshAll();
});
