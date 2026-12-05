const express = require('express');
const multer = require('multer');
const { v4: uuidv4 } = require('uuid');
const cloudinary = require('cloudinary').v2;
const AdmZip = require('adm-zip');
const https = require('https');

// --- CONFIGURATION ---
const NEW_RENDER_URL = 'https://zip-dashboard.onrender.com'; // <--- YOUR NEW URL
cloudinary.config({
  cloud_name: 'eqzwcuhn',
  api_key: '964118893375683',
  api_secret: '1pnbMRIsNJIdFyrAHacZBnryA3Q' 
});

const app = express();
const PORT = process.env.PORT || 3000;

// Use memory storage for the ZIP upload
const upload = multer({ 
    storage: multer.memoryStorage(),
    limits: { fileSize: 50 * 1024 * 1024 } // 50MB limit for ZIP
});

// ---------- Home page (Upload ZIP) ----------
app.get('/', (req, res) => {
    const html = `
        <!DOCTYPE html><html><head><title>ZIP Distributor</title>
        <style>
            body { font-family: Arial, sans-serif; max-width: 600px; margin: 40px auto; padding: 20px; background-color: #f9f9f9; }
            .box { background: #fff; padding: 20px; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.1); }
            h2 { color: #333; text-align: center; }
            input[type="text"], input[type="file"] { margin: 10px 0; display: block; width: 100%; padding: 8px; border: 1px solid #ccc; border-radius: 4px; box-sizing: border-box; }
            button { background: #0056b3; color: white; border: none; padding: 12px; border-radius: 5px; cursor: pointer; font-size: 16px; width: 100%; font-weight: bold; }
            button:hover { background: #004494; }
            .error { color: #d9534f; font-weight: bold; margin-top: 15px; text-align: center; }
            .success { color: #28a745; font-weight: bold; margin-top: 15px; text-align: center; }
            .link-box { background: #e7f3ff; padding: 15px; border-radius: 4px; word-break: break-all; margin-top: 10px; text-align: center; border: 1px dashed #0056b3; }
        </style></head><body>
        <h2>📦 ZIP Distributor Dashboard</h2>
        <div class="box">
            <h3>Upload a ZIP to Create a Dashboard</h3>
            <p style="font-size: 13px; color: #666;">The ZIP will be extracted and individual files will be shown on a public dashboard link.</p>
            <form id="uploadForm" enctype="multipart/form-data">
                <input type="text" id="dashName" placeholder="Dashboard Name (e.g., KOSPL Jan Payroll) - Required" required>
                <input type="file" name="zipFile" accept=".zip" required>
                <button type="submit">Upload & Extract ZIP</button>
            </form>
            <div id="status"></div>
        </div>
        <script>
            document.getElementById('uploadForm').addEventListener('submit', async (e) => {
                e.preventDefault();
                const status = document.getElementById('status');
                const name = document.getElementById('dashName').value.trim();
                if(!name) return;
                
                status.innerHTML = '<p class="success">Uploading and extracting... this may take a minute depending on file size.</p>';
                const formData = new FormData(e.target);

                try {
                    const res = await fetch('/upload-zip', { method: 'POST', body: formData });
                    const data = await res.json();
                    
                    if(!res.ok) throw new Error(data.error || 'Failed to upload');
                    
                    status.innerHTML = \`
                        <p class="success">✅ ZIP Extracted Successfully!</p>
                        <p>Share this dashboard link with your team:</p>
                        <div class="link-box"><a href="\${data.dashboardUrl}" target="_blank">\${data.dashboardUrl}</a></div>
                    \`;
                    e.target.reset();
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
        
        const dashboardName = req.body.dashName;
        const sessionId = uuidv4();
        
        // 1. Read the ZIP from memory
        const zip = new AdmZip(req.file.buffer);
        const zipEntries = zip.getEntries();
        
        let uploadedCount = 0;

        // 2. Loop through every file in the ZIP
        for (const entry of zipEntries) {
            if (entry.isDirectory) continue; // Skip folders
            
            const fileBuffer = entry.getData();
            const originalName = entry.entryName; // e.g., "JohnDoe.pdf" or "Folder/File.pdf"
            const safeName = originalName.replace(/[^a-zA-Z0-9.\-\/]/g, '_');

            // 3. Upload each extracted file to Cloudinary
            await new Promise((resolve, reject) => {
                const uploadStream = cloudinary.uploader.upload_stream({
                    folder: `zip-dashboards/${sessionId}`,
                    resource_type: 'auto',
                    public_id: safeName,
                    context: `dashboardName=${encodeURIComponent(dashboardName)}`
                }, (error, result) => {
                    if (error) reject(error);
                    else resolve(result);
                });
                uploadStream.end(fileBuffer);
            });
            uploadedCount++;
        }

        // 4. Return the Dashboard link
        res.json({ dashboardUrl: `${NEW_RENDER_URL}/dashboard/${sessionId}` });

    } catch (err) {
        console.error("ZIP Extract Error:", err);
        res.status(500).json({ error: 'Failed to extract and upload ZIP: ' + err.message });
    }
});

// ---------- Dashboard Page ----------
app.get('/dashboard/:id', async (req, res) => {
    const sessionId = req.params.id;
    try {
        // Fetch all extracted files for this dashboard
        const result = await cloudinary.api.resources({
            type: 'upload',
            prefix: `zip-dashboards/${sessionId}/`,
            max_results: 500
        });
        
        if (!result.resources || result.resources.length === 0) {
            return res.status(404).send('<h2>❌ Dashboard not found or expired.</h2>');
        }

        // Get the Dashboard Name
        let dashboardName = "Shared Documents";
        if (result.resources[0].context && result.resources[0].context.custom && result.resources[0].context.custom.dashboardName) {
            dashboardName = decodeURIComponent(result.resources[0].context.custom.dashboardName);
        }

        // Build the list of files
        let listHtml = '';
        result.resources.forEach(f => {
            const fileName = f.public_id.replace(`zip-dashboards/${sessionId}/`, '');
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
                input[type="text"] { width: 100%; padding: 10px; margin-bottom: 20px; border: 1px solid #ccc; border-radius: 4px; box-sizing: border-box; font-size: 16px; }
            </style></head><body>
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
// ---------- Download Single File ----------
app.get('/download/:publicId', async (req, res) => {
    try {
        const publicId = decodeURIComponent(req.params.publicId);
        const originalName = publicId.split('---').pop();
        
        const result = await cloudinary.api.resources({
            type: 'upload',
            prefix: publicId,
            max_results: 1
        });

        if (!result.resources || result.resources.length === 0) return res.status(404).send('File not found.');

        if (isExpired(result.resources[0].created_at)) {
            cloudinary.uploader.destroy(publicId);
            return res.status(410).send('This file has expired and been deleted.');
        }

        const fileUrl = result.resources[0].secure_url;
        
        // Use fetch to download the file into memory (handles redirects automatically)
        const response = await fetch(fileUrl);
        if (!response.ok) throw new Error('Failed to fetch from Cloudinary');
        
        const buffer = Buffer.from(await response.arrayBuffer());
        
        // Send the intact buffer to the user
        res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(originalName)}"`);
        res.send(buffer);

    } catch (err) {
        console.error("Download Error:", err);
        res.status(500).send('Error downloading file.');
    }
});