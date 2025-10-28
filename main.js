const { app, BrowserWindow, ipcMain, dialog, nativeImage } = require('electron');
const path = require('path');
const { exec } = require('child_process');

let mainWindow;

function createWindow() {
	const iconPath = path.join(__dirname, 'icon.png');
	const icon = nativeImage.createFromPath(iconPath);

	mainWindow = new BrowserWindow({
		width: 1100,
		height: 700,
		minWidth: 900,
		minHeight: 600,
		title: 'Windows Task Manager',
		icon: icon.isEmpty() ? undefined : icon,
		webPreferences: {
			preload: path.join(__dirname, 'preload.js'),
			contextIsolation: true,
			nodeIntegration: false,
		},
	});

	mainWindow.loadFile('index.html');
}

app.whenReady().then(() => {
	createWindow();

	app.on('activate', function () {
		if (BrowserWindow.getAllWindows().length === 0) createWindow();
	});
});

app.on('window-all-closed', function () {
	if (process.platform !== 'darwin') app.quit();
});

// Utilities
function execCmd(command, options = {}) {
	return new Promise((resolve, reject) => {
		exec(command, { windowsHide: true, maxBuffer: 10 * 1024 * 1024, ...options }, (error, stdout, stderr) => {
			if (error) {
				return reject(new Error(stderr || error.message));
			}
			resolve(stdout);
		});
	});
}

function parseTasklistCsv(csv) {
	// tasklist /fo csv /nh
	const lines = csv.trim().split(/\r?\n/).filter(Boolean);
	return lines.map(line => {
		const cols = JSON.parse(`[${line}]`); // safe: tasklist ensures CSV quoting
		return {
			imageName: cols[0],
			pid: cols[1],
			sessionName: cols[2],
			sessionNum: cols[3],
			memUsage: cols[4],
		};
	});
}

function parseServicesJson(text) {
	try {
		const data = JSON.parse(text);
		const arr = Array.isArray(data) ? data : (data ? [data] : []);
		return arr.map(s => ({ name: s.Name, status: s.State || s.Status }));
	} catch (e) {
		return [];
	}
}

// IPC Handlers
ipcMain.handle('get-processes', async () => {
	const out = await execCmd('tasklist /fo csv /nh');
	return parseTasklistCsv(out);
});

ipcMain.handle('kill-process', async (event, pid) => {
	if (!/^\d+$/.test(String(pid))) throw new Error('Invalid PID');
	try {
		await execCmd(`taskkill /PID ${pid} /F`);
		return { success: true };
	} catch (e) {
		// Could be access denied or protected process
		throw new Error(e.message.includes('Access is denied.') ? 'Access denied. Try running as Administrator.' : e.message);
	}
});

ipcMain.handle('get-services', async () => {
	// Use CIM Win32_Service to ensure full coverage of services
	const ps = '[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; Get-CimInstance Win32_Service | Select-Object Name,State,Status | ConvertTo-Json -Compress';
	const cmd = `powershell -NoProfile -ExecutionPolicy Bypass -Command "${ps}"`;
	const out = await execCmd(cmd, { shell: 'powershell.exe' });
	return parseServicesJson(out);
});

function svcCommand(action, name) {
	const valid = ['Start-Service', 'Stop-Service', 'Restart-Service'];
	if (!valid.includes(action)) throw new Error('Invalid action');
	const escaped = name.replace(/"/g, '\\"');
	return `powershell -NoProfile -Command "try { ${action} -Name \"${escaped}\" -ErrorAction Stop; Write-Output 'OK' } catch { Write-Error $_.Exception.Message; exit 1 }"`;
}

function svcCommandElevated(action, name) {
	// Uses Start-Process to elevate PowerShell and run the same action, waiting for completion and hiding the window
	const escapedName = name.replace(/`/g, '``').replace(/"/g, '``"');
	const inner = `try { ${action} -Name \"${escapedName}\" -ErrorAction Stop; Write-Output 'OK' } catch { Write-Error $_.Exception.Message; exit 1 }`;
	const argList = `-NoProfile -WindowStyle Hidden -Command \"${inner}\"`;
	return `powershell -NoProfile -Command "Start-Process PowerShell -Verb RunAs -WindowStyle Hidden -Wait -ArgumentList '${argList}'"`;
}

ipcMain.handle('service-action', async (event, { name, op }) => {
	// op in ['start','stop','restart']
	const map = { start: 'Start-Service', stop: 'Stop-Service', restart: 'Restart-Service' };
	const action = map[op];
	if (!action) throw new Error('Invalid operation');
	try {
		await execCmd(svcCommand(action, name), { shell: 'powershell.exe' });
		return { success: true, elevated: false };
	} catch (e) {
		// Try elevation as a fallback (will show UAC prompt)
		try {
			await execCmd(svcCommandElevated(action, name), { shell: 'powershell.exe' });
			return { success: true, elevated: true };
		} catch (e2) {
			throw new Error('Operation failed. This may require Administrator privileges.');
		}
	}
});
