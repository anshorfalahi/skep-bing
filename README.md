# Skep Bing (Bing Image Creator Automation)

This project automates the process of generating images using Bing Image Creator (powered by DALL-E 3) via Puppeteer. It handles logging in (via cookies), navigating the interface, selecting models, and downloading the generated images.

## Features

- **Automated Image Generation**: Generates images based on a text prompt.
- **Model Selection**: Supports switching between models (e.g., `dall-e 3`, `mai-image-1`, `gpt-4o`) if available in your interface.
- **Cookie-based Authentication**: Uses your existing Bing session to authenticate.
- **Automatic Downloading**: Saves generated images to a local directory.
- **Retry Logic**: Handles network hiccups and retries downloads.

## Prerequisites

- **Node.js**: Ensure you have Node.js installed (v14 or higher recommended).
- **Bing Account**: You need a Microsoft account to access Bing Image Creator.

## Installation

1.  Clone this repository:
    ```bash
    git clone <repository_url>
    cd <repository_directory>
    ```

2.  Install dependencies:
    ```bash
    npm install
    ```

## Configuration

### 1. Cookies Setup

This script requires authentication via cookies. You need to export your cookies from a logged-in Bing session.

1.  Open [Bing Image Creator](https://www.bing.com/images/create) in your browser and ensure you are logged in.
2.  Use a browser extension like "Cookie-Editor" (available for Chrome/Firefox) to export your cookies.
3.  Open `cookies.json` in the project root.
4.  Fill in the values for the following keys (you can copy the values from your cookie export):
    *   `_U`
    *   `.MSA.Auth`
    *   `KievRPSSecAuth`
    *   `MUID`
    *   `MUIDB`

    **Note:** The format in `cookies.json` is a simple Key-Value JSON object. If your export is an array of objects, you need to extract the `value` for each corresponding `name`.

    Example `cookies.json`:
    ```json
    {
      "_U": "your_U_cookie_value",
      ".MSA.Auth": "your_MSA_Auth_cookie_value",
      "KievRPSSecAuth": "your_KievRPSSecAuth_cookie_value",
      "MUID": "your_MUID_cookie_value",
      "MUIDB": "your_MUIDB_cookie_value"
    }
    ```

### 2. Script Configuration

Open `index.js` and modify the **KONFIGURASI** section at the top of the file to customize your generation:

```javascript
// --- KONFIGURASI ---
const PROMPT = "kucing imut lucu, ilustrasi digital"; // The image prompt
const MODEL = "mai-image-1"; // Options: "dall-e 3", "mai-image-1", "gpt-4o"
const ASPECT_RATIO = "1:1"; // Currently mostly purely informational or depends on model support
const OUTPUT_DIR = "hasil_gambar_js_parser"; // Directory to save images
const COOKIES_FILE = './cookies.json';
// -------------------
```

## Usage

Run the script using Node.js:

```bash
node index.js
```

The script will:
1.  Launch a headless browser.
2.  Authenticate using the provided cookies.
3.  Navigate to the Bing Image Creator page.
4.  Enter your prompt and generate images.
5.  Extract image URLs and download them to the `OUTPUT_DIR`.

## Troubleshooting

-   **Authentication Failed**: If the script fails to load or shows login prompts, your cookies might be expired or invalid. Refresh the Bing page in your browser and update `cookies.json` with fresh values.
-   **Timeout**: Image generation can take time. The script has built-in timeouts (up to 6 minutes for GPT models), but if it fails, check your internet connection or try again.
-   **Model Not Found**: If the specified model is not available in your region or account, the script might default to the standard model or fail to select the specific option.

## Disclaimer

This tool is for educational purposes only. Use it responsibly and respect Bing's Terms of Service. Do not use it to generate harmful or prohibited content.
