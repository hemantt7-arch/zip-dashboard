const express = require('express');
const multer = require('multer');
const { v4: uuidv4 } = require('uuid');
const { CloudinaryStorage } = require('multer-storage-cloudinary');
const cloudinary = require('cloudinary').v2;
const archiver = require('archiver');
const https = require('https');

// --- CLOUDINARY CONFIG ---
cloudinary.config({
  cloud_name: 'eqzwcuhn',
  api_key: '964118893375683',
  api_secret: '1pnbMRIsNJIdFyrAHacZBnryA3Q' 
});

const app = express();
const PORT = process.env.PORT || 3000;
const EXPIRATION_DAYS = 10;
const TEN_DAYS_MS = EXPIRATION_DAYS * 24 * 60 * 60 * 1000;

// Helper function to check if a file is older than 10 days
function isExpired(dateString) {
    if (!dateString) return false;
    return (Date.now() - new Date(dateString).getTime()) > TEN_DAYS_MS;
}

// Background cleanup function
async function cleanupExpiredFiles() {
    try {
        const result = await cloudinary.api.resources({
            type: 'upload',
            prefix: 'file-share-app/',
            max_results: 500
        });
        for (const file of result.resources) {
            if (isExpired(file.created_at)) {
                await cloudinary.uploader.destroy(file.public_id);
                console.log(`🗑️ Deleted expired file: ${file.public_id}`);
            }
        }
    } catch (err) {
        console.error("Cleanup error:", err);
    }
}

const storage = new CloudinaryStorage({
  cloudinary: cloudinary,
  params: (req, file) => {
    const sessionId = req.headers['x-session-id'] || uuidv4();
    const linkName = req.headers['x-link-name'];
    
    let originalName = Buffer.from(file.originalname, 'latin1').toString('utf8');
    let safeName = originalName.replace(/[^a-zA-Z0-9.\-]/g, '_'); 

    const params = {
      folder: 'file-share-app',
      resource_type: 'auto',
      public_id: `${sessionId}---${uuidv4()}---${safeName}`
    };

    if (linkName) {
        params.context = `name=${encodeURIComponent(linkName)}`;
    }

    return params;
  },
});

const upload = multer({ 
    storage: storage,
    limits: { fileSize: 50 * 1024 * 1024 } 
});

// ---------- Home page ----------
app.get('/', (req, res) => {
    cleanupExpiredFiles(); 

    const html = [
        '<!DOCTYPE html><html><head><title>File Share</title>',
        '<style>',
        'body { font-family: Arial, sans-serif; max-width: 700px; margin: 40px auto; padding: 20px; background-color: #f9f9f9; }',
        '.box { background: #fff; padding: 20px; border-radius: 8px; margin-bottom: 20px; box-shadow: 0 2px 4px rgba(0,0,0,0.1); }',
        'h2 { color: #333; text-align: center; }',
        'h3 { color: #555; margin-top: 0; }',
        'input[type="text"], input[type="file"] { margin: 10px 0; display: block; width: 100%; padding: 8px; border: 1px solid #ccc; border-radius: 4px; box-sizing: border-box; }',
        'button { background: #0056b3; color: white; border: none; padding: 10px 20px; border-radius: 5px; cursor: pointer; font-size: 16px; width: 100%; }',
        'button:hover { background: #004494; }',
        '.btn-green { background: #28a745; }',
        '.btn-green:hover { background: #218838; }',
        '.error-text { color: #d9534f; font-weight: bold; }',
        '.recent-item { border-bottom: 1px solid #eee; padding: 15px 0; }',
        '.recent-title { font-weight: bold; color: #333; font-size: 16px; margin-bottom: 5px; }',
        '.recent-link { font-size: 12px; color: #666; word-break: break-all; margin-bottom: 8px; }',
        '.btn-small { background: #6c757d; width: auto; padding: 6px 12px; font-size: 13px; display: inline-block; border: none; cursor: pointer; color: white; border-radius: 4px;}',
        '.btn-small:hover { background: #5a6268; }',
        '.btn-danger { background: #dc3545; margin-left: 10px; }',
        '.btn-danger:hover { background: #c82333; }',
        '.warning-box { background: #fff3cd; color: #856404; padding: 15px; border-radius: 4px; border: 1px solid #ffeeba; margin-top: 15px; font-size: 14px; line-height: 1.5; }',
        '</style></head><body>',
        '<h2>KOSPL File Sharing Portal</h2>',
        
        '<div class="box">',
        '<h3>Option 1: Create New Share Link</h3>',
        '<form id="newForm" enctype="multipart/form-data">',
        '<input type="text" id="linkName" placeholder="Name this link (e.g., KOSPL Invoices) - Optional">',
        '<input type="file" name="files" multiple required>',
        '<button type="submit">Create Link & Upload Files</button>',
        '</form>',
        '</div>',

        '<div class="box" id="recentLinksBox" style="display: none;">',
        '<h3>Your Recent Links (Saved on this device)</h3>',
        '<div id="recentLinksList"></div>',
        '</div>',
        
        '<div class="result" id="result"></div>',

        // Hidden file input used for the "Add more files" button
        '<input type="file" id="hiddenFileInput" style="display: none;" multiple>',

        '<script>',
        'window.activeSessionId = null;',
        'window.activeLinkName = "";',
        '',
        'function saveLinkToMemory(url, name) {',
        '    let links = JSON.parse(localStorage.getItem("recentLinks") || "[]");',
        '    links = links.map(l => typeof l === "string" ? { url: l, name: "Old Link (Unnamed)" } : l);',
        '    const existingIndex = links.findIndex(l => l.url === url);',
        '    if (existingIndex !== -1) { if (name) links[existingIndex].name = name; } else { links.unshift({ url: url, name: name || "Untitled Link" }); }',
        '    if (links.length > 10) links.pop();',
        '    localStorage.setItem("recentLinks", JSON.stringify(links));',
        '    loadRecentLinks();',
        '}',
        'function loadRecentLinks() {',
        '    let links = JSON.parse(localStorage.getItem("recentLinks") || "[]");',
        '    links = links.map(l => typeof l === "string" ? { url: l, name: "Old Link (Unnamed)" } : l);',
        '    const box = document.getElementById("recentLinksBox");',
        '    const list = document.getElementById("recentLinksList");',
        '    if (links.length === 0) { box.style.display = "none"; return; }',
        '    box.style.display = "block";',
        '    list.innerHTML = links.map(link => {',
        '        const sessionId = link.url.split("/").pop();',
        '        return `<div class="recent-item">',
        '            <div class="recent-title">📁 ${link.name}</div>',
        '            <div class="recent-link"><a href="${link.url}" target="_blank">${link.url}</a></div>',
        '            <div>',
        '                <button class="btn-small" onclick="useLink(\'${link.url}\', \'${sessionId}\', \'${link.name}\')">Add more files</button>',
        '                <button class="btn-small btn-danger" onclick="deleteLink(\'${link.url}\', \'${sessionId}\')">🗑️ Delete Link</button>',
        '            </div>',
        '        </div>`;',
        '    }).join("");',
        '}',
        '',
        '// When "Add more files" is clicked, open the hidden file picker',
        'function useLink(url, sessionId, linkName) {',
        '    window.activeSessionId = sessionId;',
        '    window.activeLinkName = linkName;',
        '    document.getElementById("hiddenFileInput").click();',
        '}',
        '',
        '// When files are selected from the hidden picker, upload them immediately',
        'document.getElementById("hiddenFileInput").addEventListener("change", async (e) => {',
        '    const files = e.target.files;',
        '    if (files.length === 0) return;',
        '    ',
        '    const result = document.getElementById("result");',
        '    result.innerHTML = "<div class=\'box\'><p>Uploading new files to this link… please wait.</p></div>";',
        '    ',
        '    const formData = new FormData();',
        '    for(let i=0; i<files.length; i++) { formData.append("files", files[i]); }',
        '    ',
        '    try {',
        '        const res = await fetch("/upload-add", {',
        '            method: "POST",',
        '            body: formData,',
        '            headers: { "x-session-id": window.activeSessionId, "x-link-name": window.activeLinkName }',
        '        });',
        '        const data = await res.json();',
        '        if (!res.ok) throw new Error(data.error || "Upload failed");',
        '        ',
        '        result.innerHTML = `<div class="box"><h3>✅ Files Added Successfully!</h3><p><a href="${data.shareUrl}" target="_blank">Click here to view the updated link</a></p></div>`;',
        '        e.target.value = "";', // Reset the input
        '    } catch (err) {',
        '        result.innerHTML = "<div class=\'box\'><p class=\'error-text\'>Error: " + err.message + "</p></div>";',
        '        e.target.value = "";',
        '    }',
        '});',
        '',
        'async function deleteLink(url, sessionId) {',
        '    if (!confirm("Are you sure you want to permanently delete this link and ALL its files? This cannot be undone.")) return;',
        '    try {',
        '        const res = await fetch("/delete-link/" + sessionId, { method: "POST" });',
        '        if (!res.ok) throw new Error("Failed to delete from server");',
        '        ',
        '        let links = JSON.parse(localStorage.getItem("recentLinks") || "[]");',
        '        links = links.filter(l => (typeof l === "string" ? l : l.url) !== url);',
        '        localStorage.setItem("recentLinks", JSON.stringify(links));',
        '        ',
        '        loadRecentLinks();',
        '        alert("Link and files deleted successfully.");',
        '    } catch (err) {',
        '        alert("Error: " + err.message);',
        '    }',
        '}',
        '',
        'window.onload = loadRecentLinks;',
        'async function handleUpload(form, url, sessionId) {',
        '    const result = document.getElementById("result");',
        '    result.innerHTML = "<div class=\'box\'><p>Uploading… please wait.</p></div>";',
        '    const formData = new FormData(form);',
        '    const linkName = document.getElementById("linkName").value.trim();',
        '    if(!sessionId) { sessionId = crypto.randomUUID(); }',
        '    try {',
        '        const res = await fetch(url, { ',
        '            method: "POST", ',
        '            body: formData,',
        '            headers: { "x-session-id": sessionId, "x-link-name": linkName }',
        '        });',
        '        const data = await res.json();',
        '        if (!res.ok) throw new Error(data.error || "Server crashed.");',
        '        saveLinkToMemory(data.shareUrl, linkName);',
        '        ',
        '        result.innerHTML = `<div class="box">',
        '            <h3>✅ Success!</h3>',
        '            <p>Share this link:</p>',
        '            <div style="background:#e7f3ff; padding:10px; border-radius:4px; word-break:break-all; margin-bottom:10px;">',
        '                <a href="${data.shareUrl}" target="_blank">${data.shareUrl}</a>',
        '            </div>',
        '            <div class="warning-box">',
        '                ⚠️ <strong>Important Notice:</strong> This link and all uploaded files will be <strong>permanently deleted after 10 days</strong> from today. Please download them before they expire.',
        '            </div>',
        '</div>`;',
        '        form.reset();',
        '    } catch (err) {',
        '        result.innerHTML = "<div class=\'box\'><p class=\'error-text\'>Error: " + err.message + "</p></div>";',
        '    }',
        '}',
        'document.getElementById("newForm").addEventListener("submit", (e) => { e.preventDefault(); handleUpload(e.target, "/upload-new", null); });',
        '</script></body></html>'
    ].join('\n');
    res.send(html);
});

// ---------- API: Create New Link ----------
app.post('/upload-new', (req, res) => {
    upload.array('files', 20)(req, res, (err) => {
        if (err) return res.status(500).json({ error: err.message });
        if (!req.files || req.files.length === 0) return res.status(400).json({ error: 'No files were uploaded.' });
        const sessionId = req.headers['x-session-id'];
        res.json({ shareUrl: `https://file-share-app-pz3k.onrender.com/share/${sessionId}` });
    });
});

// ---------- API: Add to Existing Link ----------
app.post('/upload-add', (req, res) => {
    upload.array('files', 20)(req, res, (err) => {
        if (err) return res.status(500).json({ error: err.message });
        if (!req.files || req.files.length === 0) return res.status(400).json({ error: 'No files were uploaded.' });
        const sessionId = req.headers['x-session-id'];
        res.json({ shareUrl: `https://file-share-app-pz3k.onrender.com/share/${sessionId}` });
    });
});

// ---------- API: Delete Entire Link ----------
app.post('/delete-link/:sessionId', async (req, res) => {
    try {
        const sessionId = req.params.sessionId;
        const result = await cloudinary.api.resources({
            type: 'upload',
            prefix: `file-share-app/${sessionId}`,
            max_results: 500
        });
        
        if (result.resources && result.resources.length > 0) {
            for (const file of result.resources) {
                await cloudinary.uploader.destroy(file.public_id);
            }
        }
        res.json({ success: true, message: 'Link deleted' });
    } catch (err) {
        console.error("Delete Error:", err);
        res.status(500).json({ error: 'Failed to delete link.' });
    }
});

// ---------- Receiver's Shared Page ----------
app.get('/share/:id', async (req, res) => {
    const sessionId = req.params.id;
    try {
        const result = await cloudinary.api.resources({
            type: 'upload',
            prefix: `file-share-app/${sessionId}`,
            max_results: 500
        });
        
        if (!result.resources || result.resources.length === 0) {
            return res.status(404).send('<h2>❌ Link not found or already expired.</h2>');
        }

        if (isExpired(result.resources[0].created_at)) {
            result.resources.forEach(f => cloudinary.uploader.destroy(f.public_id));
            return res.status(410).send('<h2>❌ This link has expired (older than ' + EXPIRATION_DAYS + ' days). Files have been deleted.</h2>');
        }

        let linkName = "Shared Files";
        if (result.resources[0].context && result.resources[0].context.custom && result.resources[0].context.custom.name) {
            linkName = decodeURIComponent(result.resources[0].context.custom.name);
        }

        let listHtml = '';
        result.resources.forEach(f => {
            const originalName = f.public_id.split('---').pop();
            const encodedId = encodeURIComponent(f.public_id);
            listHtml += `<div style="background: #f9f9f9; border: 1px solid #ddd; padding: 15px; margin-bottom: 10px; border-radius: 6px; display: flex; justify-content: space-between; align-items: center;">
                <span>📄 ${originalName}</span>
                <a href="/download/${encodedId}" style="color: #007bff; text-decoration: none; font-weight: bold;">Download</a>
            </div>`;
        });

        const html = [
            '<!DOCTYPE html><html><head><title>Shared Files</title>',
            '<style>',
            'body { font-family: Arial, sans-serif; max-width: 700px; margin: 40px auto; padding: 20px; background-color: #f9f9f9; }',
            '.box { background: #fff; padding: 20px; border-radius: 8px; margin-bottom: 20px; box-shadow: 0 2px 4px rgba(0,0,0,0.1); }',
            'h2 { color: #333; text-align: center; }',
            'h3 { color: #555; margin-top: 0; }',
            'input[type="file"] { margin: 10px 0; display: block; width: 100%; padding: 8px; border: 1px solid #ccc; border-radius: 4px; box-sizing: border-box; }',
            'button { background: #0056b3; color: white; border: none; padding: 10px 20px; border-radius: 5px; cursor: pointer; font-size: 16px; width: 100%; }',
            'button:hover { background: #004494; }',
            '.btn-green { background: #28a745; }',
            '.btn-green:hover { background: #218838; }',
            '.btn-zip { display: inline-block; text-align: center; background: #e67e22; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px; font-weight: bold; margin-bottom: 20px; width: 100%; box-sizing: border-box; }',
            '.error-text { color: #d9534f; font-weight: bold; }',
            '.warning-box { background: #fff3cd; color: #856404; padding: 15px; border-radius: 4px; border: 1px solid #ffeeba; margin-bottom: 20px; font-size: 14px; text-align: center; font-weight: bold; }',
            '</style></head><body>',
            '<h2>📁 ' + linkName + '</h2>',
            
            '<div class="warning-box">',
            '⚠️ Notice: These files are set to automatically delete after 10 days.',
            '</div>',

            '<div class="box">',
            '<h3>📂 Shared Files (' + result.resources.length + ')</h3>',
            '<a href="/download-all/' + sessionId + '" class="btn-zip">⬇ Download All as ZIP</a>',
            '<div>' + listHtml + '</div>',
            '</div>',

            '<div class="box">',
            '<h3>Upload More Files to This Link</h3>',
            '<form id="uploadMoreForm">',
            '<input type="file" id="moreFiles" multiple required>',
            '<button type="submit" class="btn-green">Upload Files</button>',
            '</form>',
            '<div id="uploadStatus"></div>',
            '</div>',

            '<script>',
            'document.getElementById("uploadMoreForm").addEventListener("submit", async (e) => {',
            '    e.preventDefault();',
            '    const files = document.getElementById("moreFiles").files;',
            '    if(files.length === 0) return;',
            '    const status = document.getElementById("uploadStatus");',
            '    status.innerHTML = "<p style=\'color:#0056b3;\'>Uploading... please wait.</p>";',
            '    ',
            '    const formData = new FormData();',
            '    for(let i=0; i<files.length; i++) { formData.append("files", files[i]); }',
            '    ',
            '    try {',
            '        const res = await fetch("/upload-add", {',
            '            method: "POST",',
            '            body: formData,',
            '            headers: { "x-session-id": "' + sessionId + '", "x-link-name": "' + linkName + '" }',
            '        });',
            '        const data = await res.json();',
            '        if (!res.ok) throw new Error(data.error || "Upload failed");',
            '        window.location.reload();',
            '    } catch(err) {',
            '        status.innerHTML = "<p class=\'error-text\'>Error: " + err.message + "</p>";',
            '    }',
            '});',
            '</script>',
            '</body></html>'
        ].join('\n');
        res.send(html);
    } catch (err) {
        res.status(500).send('Server Error: ' + err.message);
    }
});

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
        
        const response = await fetch(fileUrl);
        if (!response.ok) throw new Error('Failed to fetch from Cloudinary');
        
        const buffer = Buffer.from(await response.arrayBuffer());
        
        res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(originalName)}"`);
        res.setHeader('Content-Type', response.headers.get('content-type') || 'application/octet-stream');
        res.send(buffer);

    } catch (err) {
        console.error("Download Error:", err);
        res.status(500).send('Error downloading file.');
    }
});

// ---------- Download All (ZIP) ----------
app.get('/download-all/:sessionId', async (req, res) => {
    const sessionId = req.params.sessionId;
    try {
        const result = await cloudinary.api.resources({
            type: 'upload',
            prefix: `file-share-app/${sessionId}`,
            max_results: 500
        });

        if (!result.resources || result.resources.length === 0) return res.status(404).send('No files found.');

        if (isExpired(result.resources[0].created_at)) {
            result.resources.forEach(f => cloudinary.uploader.destroy(f.public_id));
            return res.status(410).send('This link has expired and files have been deleted.');
        }

        res.attachment(`${sessionId}.zip`);
        const archive = archiver('zip', { zlib: { level: 9 } });
        archive.on('error', (err) => res.status(500).send({ error: err.message }));
        archive.pipe(res);

        for (const file of result.resources) {
            const originalName = file.public_id.split('---').pop();
            const fileRes = await fetch(file.secure_url);
            const buffer = Buffer.from(await fileRes.arrayBuffer());
            archive.append(buffer, { name: originalName });
        }

        archive.finalize();
    } catch (err) {
        res.status(500).send('Server Error');
    }
});

app.listen(PORT, () => {
    console.log('✅ Server running on port ' + PORT);
});