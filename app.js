const express = require('express');
const multer = require('multer');
const { v4: uuidv4 } = require('uuid');
const cloudinary = require('cloudinary').v2;
const AdmZip = require('adm-zip');
const https = require('https');

// --- CLOUDINARY CONFIG ---
cloudinary.config({
  cloud_name: 'eqzwcuhn',
  api_key: '964118893375683',
  api_secret: '1pnbMRIsNJIdFyrAHacZBnryA3Q' 
});

const app = express();
const PORT = process.env.PORT || 3000;

const upload = multer({ 
    storage: multer.memoryStorage(),
    limits: { fileSize: 50 * 1024 * 1024 } 
});

// ---------- Main Dashboard Page ----------
app.get('/', async (req, res) => {
    let foldersHtml = '<p style="text-align:center; color:#666;">No folders uploaded yet.</p>';
    
    try {
        const result = await cloudinary.api.resources({
            type: 'upload',
            prefix: 'zip-dashboards/',
            max_results: 500
        });

        if (result.resources && result.resources.length > 0) {
            const folders = {};

            result.resources.forEach(f => {
                const parts = f.public_id.split('/');
                if (parts.length >= 3) {
                    const sessionId = parts[1];
                    const fileNamePart = f.public_id.substring(f.public_id.indexOf(sessionId) + sessionId.length + 1);
                    const nameParts = fileNamePart.split('__SEP__');
                    
                    if (!folders[sessionId]) {
                        let name = "Untitled Folder";
                        if (nameParts.length > 1) {
                            const decodedName = decodeURIComponent(nameParts[0].replace(/_/g, '%'));
                            if (decodedName && decodedName !== 'undefined') {
                                name = decodedName;
                            }
                        } else if (f.created_at) {
                            name = "Folder (" + new Date(f.created_at).toLocaleDateString() + ")";
                        }

                        folders[sessionId] = {
                            id: sessionId,
                            name: name,
                            fileCount: 0
                        };
                    }
                    folders[sessionId].fileCount++;
                }
            });

            const folderArray = Object.values(folders);
            if (folderArray.length > 0) {
                foldersHtml = folderArray.map(folder => `
                    <div class="folder-card">
                        <div>
                            <h4 style="margin: 0 0 5px 0; color: #333;">📁 ${folder.name}</h4>
                            <span style="font-size: 13px; color: #666;">${folder.fileCount} files inside</span>
                        </div>
                        <a href="/dashboard/${folder.id}" class="btn-view">View Files</a>
                    </div>
                `).join('');
            }
        }
    } catch (err) {
        console.error("Error fetching folders:", err);
        foldersHtml = '<p style="text-align:center; color:#d9534f;">Error loading folders.</p>';
    }

    const html = `
        <!DOCTYPE html><html><head><title>ZIP Distributor</title>
        <style>
            body { font-family: Arial, sans-serif; max-width: 700px; margin: 40px auto; padding: 20px; background-color: #f9f9f9; }
            .box { background: #fff; padding: 20px; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.1); margin-bottom: 20px; }
            h2 { color: #333; text-align: center; }
            h3 { color: #555; margin-top: 0; border-bottom: 2px solid #eee; padding-bottom: 10px; }
            input[type="text"], input[type="file"] { margin: 10px 0; display: block; width: 100%; padding: 10px; border: 1px solid #ccc; border-radius: 4px; box-sizing: border-box; }
            button { background: #0056b3; color: white; border: none; padding: 12px; border-radius: 5px; cursor: pointer; font-size: 16px; width: 100%; font-weight: bold; }
            button:hover { background: #004494; }
            .error { color: #d9534f; font-weight: bold; margin-top: 15px; text-align: center; }
            .success { color: #28a745; font-weight: bold; margin-top: 15px; text-align: center; }
            .folder-card { display: flex; justify-content: space-between; align-items: center; background: #f9f9f9; border: 1px solid #ddd; padding: 15px; margin-bottom: 10px; border-radius: 6px; }
            .folder-card:hover { background: #f1f1f1; }
            .btn-view { background: #28a745; color: white; padding: 8px 15px; text-decoration: none; border-radius: 4px; font-size: 14px; font-weight: bold; width: auto; display: inline-block; }
            .btn-view:hover { background: #218838; }
        </style></head><body>
        
        <h2>📦 KOSPL ZIP Distributor</h2>
        
        <div class="box">
            <h3>Upload a ZIP Folder</h3>
            <form id="uploadForm" enctype="multipart/form-data">
                <input type="text" id="dashName" name="dashName" placeholder="Folder Name (e.g., Jan Payroll) - Required" required>
                <input type="file" name="zipFile" accept=".zip" required>
                <button type="submit">Upload & Extract ZIP</button>
            </form>
            <div id="status"></div>
        </div>

        <div class="box">
            <h3>Available Folders</h3>
            ${foldersHtml}
        </div>

        <script>
            document.getElementById('uploadForm').addEventListener('submit', async (e) => {
                e.preventDefault();
                const status = document.getElementById('status');
                const name = document.getElementById('dashName').value.trim();
                if(!name) return;
                
                status.innerHTML = '<p class="success">Uploading and extracting... please wait.</p>';
                const formData = new FormData(e.target);

                try {
                    const res = await fetch('/upload-zip', { method: 'POST', body: formData });
                    const data = await res.json();
                    
                    if(!res.ok) throw new Error(data.error || 'Failed to upload');
                    
                    status.innerHTML = '<p class="success">✅ ZIP Extracted Successfully! Refreshing...</p>';
                    setTimeout(() => window.location.reload(), 1500);
                } catch (err) {
                    status.innerHTML = '<p class="error">Error: ' + err.message + '</p>';
                }
            });
        </script>
        </body></html>
    `;
    res.send(html);
});

// ---------- API: Upload & Extract ZIP ----------
app.post('/upload-zip', upload.single('zipFile'), async (req, res) => {
    try {
        if (!req.file) return res.status(400).json({ error: 'No ZIP file uploaded.' });
        
        const dashboardName = req.body.dashName || "Untitled Folder";
        const sessionId = uuidv4();
        
        const zip = new AdmZip(req.file.buffer);
        const zipEntries = zip.getEntries();

        for (const entry of zipEntries) {
            if (entry.isDirectory) continue;
            
            const fileBuffer = entry.getData();
            const originalName = entry.entryName;
            
            // FIX: Split by '/' to get only the base filename, then sanitize
            const baseName = originalName.split('/').pop();
            const safeName = baseName.replace(/[^a-zA-Z0-9.\-]/g, '_');
            const safeDashName = encodeURIComponent(dashboardName).replace(/%/g, '_'); 

            await new Promise((resolve, reject) => {
                const uploadStream = cloudinary.uploader.upload_stream({
                    folder: `zip-dashboards/${sessionId}`,
                    resource_type: 'auto',
                    public_id: `${safeDashName}__SEP__${safeName}`
                }, (error, result) => {
                    if (error) reject(error);
                    else resolve(result);
                });
                uploadStream.end(fileBuffer);
            });
        }

        res.json({ success: true });

    } catch (err) {
        console.error("ZIP Extract Error:", err);
        res.status(500).json({ error: 'Failed to extract and upload ZIP: ' + err.message });
    }
});

// ---------- Folder View Page ----------
app.get('/dashboard/:id', async (req, res) => {
    const sessionId = req.params.id;
    try {
        const result = await cloudinary.api.resources({
            type: 'upload',
            prefix: `zip-dashboards/${sessionId}/`,
            max_results: 500
        });
        
        if (!result.resources || result.resources.length === 0) {
            return res.status(404).send('<h2 style="text-align:center;">❌ Folder not found or empty. <br><br><a href="/">Go Back</a></h2>');
        }

        let dashboardName = "Shared Documents";
        const firstFileId = result.resources[0].public_id;
        const fileNamePart = firstFileId.substring(firstFileId.indexOf(sessionId) + sessionId.length + 1);
        const nameParts = fileNamePart.split('__SEP__');
        
        if (nameParts.length > 1) {
            const decodedName = decodeURIComponent(nameParts[0].replace(/_/g, '%'));
            if (decodedName && decodedName !== 'undefined') {
                dashboardName = decodedName;
            }
        }

        let listHtml = '';
        result.resources.forEach(f => {
            const filePathPart = f.public_id.substring(f.public_id.indexOf(sessionId) + sessionId.length + 1);
            const nameParts = filePathPart.split('__SEP__');
            
            let fileName = nameParts.length > 1 ? nameParts[1] : filePathPart;
            
            // FIX: Strip any remaining folder paths from the display name
            fileName = fileName.split('/').pop();
            
            const encodedId = encodeURIComponent(f.public_id);
            
            listHtml += `
                <tr>
                    <td style="padding: 12px; border-bottom: 1px solid #eee;">
                        📄 <strong>${fileName}</strong>
                    </td>
                    <td style="padding: 12px; border-bottom: 1px solid #eee; text-align: right;">
                        <a href="/download/${encodedId}" style="background: #28a745; color: white; padding: 6px 12px; text-decoration: none; border-radius: 4px; font-size: 14px;">Download</a>
                    </td>
                </tr>
            `;
        });

        const html = `
            <!DOCTYPE html><html><head><title>${dashboardName}</title>
            <style>
                body { font-family: Arial, sans-serif; max-width: 800px; margin: 40px auto; padding: 20px; background-color: #f9f9f9; }
                .box { background: #fff; padding: 20px; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.1); }
                h2 { color: #333; text-align: center; margin-bottom: 5px; }
                .subtitle { text-align: center; color: #666; margin-bottom: 20px; font-size: 14px; }
                table { width: 100%; border-collapse: collapse; }
                input[type="text"] { width: 100%; padding: 12px; margin-bottom: 20px; border: 1px solid #ccc; border-radius: 4px; box-sizing: border-box; font-size: 16px; }
                .btn-back { display: inline-block; margin-bottom: 20px; color: #0056b3; text-decoration: none; font-weight: bold; }
                .btn-back:hover { text-decoration: underline; }
            </style></head><body>
                <a href="/" class="btn-back">← Back to Main Dashboard</a>
                
                <div class="box">
                    <h2>📁 ${dashboardName}</h2>
                    <p class="subtitle">${result.resources.length} files available for download</p>
                    
                    <input type="text" id="searchInput" onkeyup="filterTable()" placeholder="🔍 Search for your name or file...">
                    
                    <table id="fileTable">
                        <tbody>
                            ${listHtml}
                        </tbody>
                    </table>
                </div>

                <script>
                    function filterTable() {
                        const input = document.getElementById("searchInput");
                        const filter = input.value.toUpperCase();
                        const table = document.getElementById("fileTable");
                        const tr = table.getElementsByTagName("tr");

                        for (let i = 0; i < tr.length; i++) {
                            const td = tr[i].getElementsByTagName("td")[0];
                            if (td) {
                                const txtValue = td.textContent || td.innerText;
                                if (txtValue.toUpperCase().indexOf(filter) > -1) {
                                    tr[i].style.display = "";
                                } else {
                                    tr[i].style.display = "none";
                                }
                            }
                        }
                    }
                </script>
            </body></html>
        `;
        res.send(html);
    } catch (err) {
        res.status(500).send('Server Error: ' + err.message);
    }
});

// ---------- Download Single File ----------
app.get('/download/:publicId', async (req, res) => {
    try {
        const publicId = decodeURIComponent(req.params.publicId);
        
        const result = await cloudinary.api.resources({
            type: 'upload',
            prefix: publicId,
            max_results: 1
        });

        if (!result.resources || result.resources.length === 0) {
            return res.status(404).send('File not found in Cloudinary.');
        }

        const fileUrl = result.resources[0].secure_url;
        
        const fullPath = result.resources[0].public_id;
        const parts = fullPath.split('__SEP__');
        let displayName = parts.length > 1 ? parts[1] : fullPath.split('/').pop();
        
        // FIX: Strip folder path for the downloaded file name as well
        displayName = displayName.split('/').pop();

        const response = await fetch(fileUrl);
        if (!response.ok) throw new Error('Failed to fetch from Cloudinary');
        
        const buffer = Buffer.from(await response.arrayBuffer());

        res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(displayName)}"`);
        res.setHeader('Content-Type', response.headers.get('content-type') || 'application/octet-stream');
        res.send(buffer);

    } catch (err) {
        console.error("Download Error:", err);
        res.status(500).send('Error downloading file. ' + err.message);
    }
});

app.listen(PORT, () => {
    console.log('✅ ZIP Dashboard running on port ' + PORT);
});