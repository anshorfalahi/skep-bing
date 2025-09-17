const cheerio = require('cheerio');
const fs = require('fs');
const path = require('path');
const https = require('https');

// --- KONFIGURASI ---
const PROMPT = "kucing imut lucu, ilustrasi digital";
const MODEL = "dalle";
const ASPECT_RATIO = "1:1";
const QUANTITY = 4;
const OUTPUT_DIR = "hasil_gambar_js_parser";
const COOKIES_FILE = './cookies.json';
// -------------------x

const BASE_URL = "https://www.bing.com";
const CREATE_URL = BASE_URL + "/images/create";

async function downloadImage(url, filepath, cookieString) {
    // DIUBAH: Impor fetch di dalam fungsi yang membutuhkannya
    const fetch = (await import('node-fetch')).default;
    try {
        const response = await fetch(url, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
                'Cookie': cookieString
            }
        });
        if (!response.ok) {
            throw new Error(`[✘] Gagal download: Status ${response.status} untuk ${url}`);
        }
        const fileStream = fs.createWriteStream(filepath);
        await new Promise((resolve, reject) => {
            response.body.pipe(fileStream);
            response.body.on("error", reject);
            fileStream.on("finish", resolve);
        });
        console.log(`[✔] Tersimpan: ${filepath}`);
    } catch (error) {
        console.error(error.message);
    }
}

async function createImages(prompt, model, aspect, quantity) {
    // DIUBAH: Impor fetch secara dinamis di awal fungsi
    const fetch = (await import('node-fetch')).default;

    let cookies;
    try {
        const cookiesString = fs.readFileSync(COOKIES_FILE, 'utf-8');
        cookies = JSON.parse(cookiesString);
    } catch (error) {
        throw new Error(`[!] Error: Gagal memuat file '${COOKIES_FILE}'. Pastikan file ada dan formatnya benar.`);
    }
    const cookieString = Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ');

    const headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
        "Referer": "https://www.bing.com/images/create",
        "Cookie": cookieString
    };

    const params = new URLSearchParams({
        q: prompt,
        rt: "4",
        FORM: "GENCRE"
    });
    if (model === 'dalle') {
        params.set('mdl', 'dalle');
        params.set('ar', aspect);
    }

    console.log("[*] Mengirim request awal ke Bing...");
    const initialResponse = await fetch(`${CREATE_URL}?${params.toString()}`, {
        method: 'POST',
        headers: headers,
        redirect: 'manual'
    });

    if (initialResponse.status !== 302) {
        console.error(`[!] Gagal mendapatkan redirect. Status: ${initialResponse.status}`);
        const errorHtml = await initialResponse.text();
        fs.writeFileSync('debug_redirect_failed.html', errorHtml);
        throw new Error("Cek debug_redirect_failed.html");
    }

    let resultUrl = initialResponse.headers.get('location');
    if (resultUrl.startsWith('/')) {
        resultUrl = BASE_URL + resultUrl;
    }
    console.log(`[*] Redirect ke: ${resultUrl}`);

    const retries = 5;
    const delay = 3000;
    let finalHtml = "";

    for (let attempt = 1; attempt <= retries; attempt++) {
        console.log(`[*] Cek hasil (attempt ${attempt}/${retries})`);
        const resp = await fetch(resultUrl, { headers });
        finalHtml = await resp.text();

        if (resp.status !== 200) {
            await new Promise(resolve => setTimeout(resolve, delay));
            continue;
        }

        const $ = cheerio.load(finalHtml);
        const resultsContainer = $('.image-row-container');

        if (resultsContainer.length > 0) {
            console.log("[✔] Kontainer gambar ditemukan, mulai parsing...");
            const results = [];
            
            resultsContainer.find("a[id^='img-cont-']").each((i, el) => {
                const mAttr = $(el).attr('m');
                if (!mAttr) return;

                try {
                    const mJson = JSON.parse(mAttr);
                    const customDataStr = mJson.CustomData;
                    if (!customDataStr) return;

                    const customJson = JSON.parse(customDataStr);
                    const mediaUrl = customJson.MediaUrl;
                    if (mediaUrl) {
                        const cleanUrl = mediaUrl.split('?')[0];
                        if (!results.includes(cleanUrl)) {
                            results.push(cleanUrl);
                        }
                    }
                } catch (e) {
                    console.warn(`[!] Gagal parsing atribut 'm': ${e}`);
                }
            });

            if (results.length > 0) {
                console.log(`[✔] Ekstraksi URL berhasil di attempt ${attempt}`);
                return results.slice(0, quantity);
            }
        } else {
            console.log(`[*] Kontainer gambar belum siap, tunggu ${delay / 1000}s...`);
            await new Promise(resolve => setTimeout(resolve, delay));
        }
    }

    fs.writeFileSync('debug_step2_js.html', finalHtml);
    throw new Error("[!] Tidak menemukan gambar setelah semua percobaan. Cek debug_step2_js.html");
}

async function run() {
    try {
        const urls = await createImages(PROMPT, MODEL, ASPECT_RATIO, QUANTITY);
        console.log(`\n[*] Ditemukan ${urls.length} gambar:`);
        urls.forEach(url => console.log(` -> ${url}`));

        console.log(`\n[*] Mulai mengunduh gambar...`);
        if (!fs.existsSync(OUTPUT_DIR)) {
            fs.mkdirSync(OUTPUT_DIR);
        }

        const cookiesString = fs.readFileSync(COOKIES_FILE, 'utf-8');
        const cookies = JSON.parse(cookiesString);
        const cookieHeader = Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ');

        const downloadPromises = urls.map((url, i) => {
            const fullResUrl = `${url}?pid=ImgGn`;
            const filepath = path.join(OUTPUT_DIR, `image_${i + 1}.jpg`);
            return downloadImage(fullResUrl, filepath, cookieHeader);
        });

        await Promise.all(downloadPromises);
        console.log("\n[✔] Semua proses selesai.");

    } catch (error) {
        console.error(`\n[!!!] PROSES GAGAL: ${error.message}`);
    }
}

run();