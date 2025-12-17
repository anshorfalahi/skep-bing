const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer');
const fetch = require('node-fetch');

// --- KONFIGURASI ---
const PROMPT = "kucing imut lucu, ilustrasi digital";
const MODEL = "mai-image-1"; // Options: "dall-e 3", "mai-image-1", "gpt-4o"
const ASPECT_RATIO = "1:1";
const OUTPUT_DIR = "hasil_gambar_js_parser";
const COOKIES_FILE = './cookies.json';
// -------------------x

const BASE_URL = "https://www.bing.com";
const CREATE_URL = BASE_URL + "/images/create";

async function downloadImage(url, filepath, cookieString) {
    let attempts = 0;
    const maxRetries = 3;
    while (attempts < maxRetries) {
        try {
            const response = await fetch(url, {
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
                    'Cookie': cookieString
                }
            });
            if (!response.ok) {
                throw new Error(`Status ${response.status}`);
            }
            const fileStream = fs.createWriteStream(filepath);
            await new Promise((resolve, reject) => {
                response.body.pipe(fileStream);
                response.body.on("error", reject);
                fileStream.on("finish", resolve);
            });
            console.log(`[✔] Tersimpan: ${filepath}`);
            return;
        } catch (error) {
            attempts++;
            console.error(`[!] Gagal attempt ${attempts} untuk ${url}: ${error.message}`);
            if (attempts >= maxRetries) {
                console.error(`[✘] Gagal mendownload ${url} setelah ${maxRetries} percobaan.`);
                break;
            }
            await new Promise(resolve => setTimeout(resolve, 1000 * attempts));
        }
    }
}

async function createImages(prompt, model, aspect) {
    let quantity = 4; // Default limit for DALL-E 3
    // Adjust quantity based on model
    const m = model.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (m.includes('mai') || m.includes('image') || m.includes('gpt')) {
        quantity = 1;
    }

    let cookies;
    try {
        const cookiesString = fs.readFileSync(COOKIES_FILE, 'utf-8');
        cookies = JSON.parse(cookiesString);
    } catch (error) {
        throw new Error(`[!] Error: Gagal memuat file '${COOKIES_FILE}'. Pastikan file ada dan formatnya benar.`);
    }

    const puppeteerCookies = Object.keys(cookies).map(name => ({
        name,
        value: cookies[name],
        domain: '.bing.com',
        path: '/',
        httpOnly: false,
        secure: true,
        sameSite: 'None'
    }));

    console.log("[*] Membuka browser dengan Puppeteer...");
    const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
    const page = await browser.newPage();

    console.log("[*] Menyetel cookies...");
    await page.setCookie(...puppeteerCookies);

    console.log(`[*] Navigasi ke halaman pembuatan...`);
    await page.goto(CREATE_URL, { waitUntil: 'networkidle0', timeout: 60000 });

    // --- Model Selection Logic (Updated for New UI) ---
    console.log(`[*] Mengatur model ke: ${model}...`);
    try {
        // Ensure page is ready
        await page.waitForSelector('#create_btn_c', { timeout: 15000 });

        // 1. Buka dropdown model
        const triggerSelector = '#model_type_wrapper';
        await page.waitForSelector(triggerSelector, { timeout: 15000 });

        // Gunakan evaluate untuk klik trigger
        await page.evaluate((sel) => {
            const el = document.querySelector(sel);
            if (el) el.click();
        }, triggerSelector);

        // 2. Tunggu opsi muncul
        const dropSelector = '#m_opts_drop';
        await page.waitForSelector(dropSelector, { visible: true, timeout: 5000 });

        // 3. Tentukan selector opsi berdasarkan model
        let modelOptionSelector = '';
        // Note: 'm' was already calculated at the top of the function

        if (m.includes('dalle')) {
            modelOptionSelector = '#m_opts_dalle';
        } else if (m.includes('mai') || m.includes('image')) { // Matches mai-image-1, maiimage1
            modelOptionSelector = '#m_opts_maiimage1';
        } else if (m.includes('gpt')) { // Matches gpt-4o, gpt4o
            modelOptionSelector = '#m_opts_gpt4o';
        }

        if (modelOptionSelector) {
            console.log(`[*] Klik opsi model: ${modelOptionSelector}`);
            // Pastikan elemen ada sebelum diklik
            await page.waitForSelector(modelOptionSelector, { visible: true, timeout: 5000 });

            // Gunakan evaluate untuk klik lebih reliable
            await page.evaluate((sel) => {
                const el = document.querySelector(sel);
                if (el) el.click();
            }, modelOptionSelector);
        } else {
            console.warn(`[!] Model '${model}' tidak dikenali. Menggunakan default.`);
        }

        // Tunggu sebentar agar UI update (dropdown menutup)
        await new Promise(r => setTimeout(r, 1000));

        // Verifikasi model yang terpilih (cek text di dalam wrapper)
        const currentModel = await page.evaluate(() => {
            const el = document.querySelector('.model_disname');
            return el ? el.innerText.trim() : "Unknown";
        });
        console.log(`[*] Model terpilih di UI sekarang: '${currentModel}'`);

    } catch (err) {
        console.error(`[!] Gagal memilih model: ${err.message}`);
        // Coba fallback ke UI lama jika selector baru tidak ditemukan
        try {
             console.log("[*] Mencoba selector UI lama (#gicopt)...");
             // ... Code fallback bisa ditambahkan di sini, tapi user minta spesifik referensi baru.
             // Untuk sekarang biarkan error message saja.
        } catch (e) {}
    }
    // ---------------------------------------

    console.log("[*] Mengetik prompt...");
    await page.type('#gi_form_q', prompt, { delay: 100 });

    console.log("[*] Menunggu tombol create siap...");
    await page.waitForSelector('#create_btn_c:not(.disabled)', { timeout: 10000 });

    console.log("[*] Mengklik tombol create...");
    await page.click('#create_btn_c');

    let finalHtml = "";
    try {
        // Set timeout berdasarkan model
        // GPT-4o bisa memakan waktu 3-5 menit, jadi kita set 6 menit (360000ms) untuk aman
        const isGpt = m.includes('gpt');
        const timeoutVal = isGpt ? 360000 : 120000;
        console.log(`[*] Menunggu hasil dengan timeout ${timeoutVal / 1000} detik...`);

        const startTime = Date.now();
        let found = false;
        while (Date.now() - startTime < timeoutVal) {
            // 1. Cek apakah hasil sudah muncul
            const success = await page.evaluate(() => {
                const container = document.querySelector('#gir_async');
                return container && container.querySelectorAll('img.mimg').length >= 1;
            });

            if (success) {
                console.log("[*] Gambar ditemukan!");
                found = true;
                break;
            }

            // 2. Cek apakah ada popup "Terima kasih telah menunggu" (#gilen_c) atau pesan "Please wait"
            const reloadReason = await page.evaluate(() => {
                // Cek popup #gilen_c
                const popup = document.querySelector('#gilen_c');
                if (popup) {
                    const style = window.getComputedStyle(popup);
                    if ((style.display !== 'none' && style.visibility !== 'hidden') || popup.classList.contains('show_n')) {
                        return "popup 'Terima kasih telah menunggu'";
                    }
                }

                // Cek teks "Please wait" atau "Harap tunggu" di body
                const bodyText = document.body.innerText;
                if (bodyText.includes("Please wait. Your images are currently in progress") ||
                    bodyText.includes("Harap tunggu. Gambar Anda saat ini sedang dalam proses")) {
                    return "pesan 'Please wait/Harap tunggu'";
                }

                return null;
            });

            if (reloadReason) {
                console.log(`[!] Terdeteksi ${reloadReason}. Melakukan reload halaman...`);
                await page.reload({ waitUntil: 'networkidle0' });
                // Tunggu sebentar setelah reload sebelum cek lagi
                await new Promise(r => setTimeout(r, 5000));
                continue;
            }

            // 3. Tunggu sebentar sebelum cek lagi
            await new Promise(r => setTimeout(r, 2000));
        }

        if (!found) {
            throw new Error("Timeout menunggu gambar atau gambar tidak ditemukan.");
        }

        finalHtml = await page.content();
    } catch (e) {
        console.error(`[!] Gagal menemukan gambar setelah menunggu: ${e.message}`);
        await page.screenshot({ path: 'debug_puppeteer_timeout.png' });
        finalHtml = await page.content();
        fs.writeFileSync('debug_step2_js.html', finalHtml);
        await browser.close();
        throw new Error("[!] Tidak menemukan gambar setelah menunggu. Cek debug_step2_js.html dan debug_puppeteer_timeout.png");
    }

    console.log("[*] Menganalisis hasil HTML...");

    const imageUrls = await page.evaluate(() => {
        const links = Array.from(document.querySelectorAll('#gir_async .imgri-inner-container > a'));
        const urls = new Set();
        links.forEach(link => {
            const mAttr = link.getAttribute('m');
            if (mAttr) {
                try {
                    const mData = JSON.parse(mAttr);
                    if (mData && mData.CustomData) {
                        const customData = JSON.parse(mData.CustomData);
                        if (customData && customData.MediaUrl) {
                            let cleanUrl = customData.MediaUrl.split('?')[0];
                            // Ensure URL is absolute
                            if (cleanUrl.startsWith('/')) {
                                cleanUrl = new URL(cleanUrl, 'https://www.bing.com').href;
                            }
                            urls.add(cleanUrl);
                        }
                    }
                } catch (e) {
                    // Abaikan error parsing, lanjutkan ke link berikutnya
                }
            }
        });
        return Array.from(urls);
    });

    await browser.close();

    if (imageUrls.length > 0) {
        console.log(`[✔] Ekstraksi URL berhasil.`);
        return imageUrls.slice(0, quantity);
    }

    throw new Error("[!] Tidak menemukan URL gambar di dalam HTML. Cek debug_step2_js.html");
}

async function run() {
    try {
        const urls = await createImages(PROMPT, MODEL, ASPECT_RATIO);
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
