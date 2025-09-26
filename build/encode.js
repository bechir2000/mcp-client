import { compress } from "snappyjs";
export function copyURL(code) {
    const base = "https://www.egencia-test.com/uitk-react-doc-site/playground/";
    const compressed = compress(Buffer.from(code));
    const encoded = encodeURIComponent(Buffer.from(compressed).toString("base64"));
    const url = `${base}#${encoded}`;
    return url;
}
