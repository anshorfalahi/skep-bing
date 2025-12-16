const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer');
const fetch = require('node-fetch');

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

async function createImages(prompt, model, aspect, quantity) {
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

    // Buka pengaturan model
    console.log("[*] Membuka pengaturan model...");
    try {
        await page.waitForSelector('#gicopt', { timeout: 10000 });
        await page.click('#gicopt');

        await page.waitForSelector('#gicod_cont', { timeout: 10000 });

        // Pilih Model
        let modelSelector;
        const m = model.toLowerCase().replace(/[^a-z0-9]/g, '');

        if (m.includes('mai')) {
            modelSelector = '#mdl_tab_maiimage1';
        } else if (m.includes('gpt4o')) {
            modelSelector = '#mdl_tab_gpt4o';
        } else {
            // Default ke dalle
            modelSelector = '#mdl_tab_dalle';
        }

        console.log(`[*] Memilih model ${model} (selector: ${modelSelector})...`);
        if (await page.$(modelSelector)) {
             await page.click(modelSelector);
        } else {
             console.warn(`[!] Selector model ${modelSelector} tidak ditemukan.`);
        }

        // Pilih Rasio Aspek
        if (aspect) {
             const ratioClass = `ratio-${aspect.replace(':', '-')}`;
             const ratioSelector = `.aspect_ratio_option.${ratioClass}`;

             console.log(`[*] Memilih rasio aspek ${aspect} (selector: ${ratioSelector})...`);
             if (await page.$(ratioSelector)) {
                  await page.click(ratioSelector);
             } else {
                  console.warn(`[!] Selector rasio ${ratioSelector} tidak ditemukan.`);
             }
        }

        // Klik Selesai
        console.log("[*] Menyimpan pengaturan...");
        await page.click('#gicod_done');
        await new Promise(r => setTimeout(r, 1000));

    } catch (e) {
        console.error(`[!] Gagal mengatur model/rasio: ${e.message}`);
    }

    console.log("[*] Mengetik prompt...");
    await page.type('#gi_form_q', prompt, { delay: 100 });

    console.log("[*] Menunggu tombol create siap...");
    await page.waitForSelector('#create_btn_c:not(.disabled)', { timeout: 10000 });

    console.log("[*] Mengklik tombol create...");
    await page.click('#create_btn_c');

    let finalHtml = "";
    try {
        console.log("[*] Menunggu selector '#gir_async' muncul...");
        await page.waitForSelector('#gir_async', { timeout: 120000 });

        console.log("[*] Menunggu gambar di dalam '#gir_async'...");
        await page.waitForFunction(() => {
            const container = document.querySelector('#gir_async');
            return container && container.querySelectorAll('img.mimg').length >= 1;
        }, { timeout: 120000 });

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
                            const cleanUrl = customData.MediaUrl.split('?')[0];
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
