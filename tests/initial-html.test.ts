import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";

test("initial HTML provides navigation, product shell and contact without JavaScript", async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const dom = new JSDOM(html, { url: "https://shop.example/#contact" });
  try {
    const doc = dom.window.document;
    assert.match(doc.title, /Eliah & Co\./);
    assert.ok(doc.querySelector('nav a[href="#contact"]'));
    assert.ok(doc.querySelector('#shop .grid-shell'));
    const contact = doc.querySelector('#contact');
    assert.ok(contact);
    assert.match(contact.textContent || '', /Kitwe, Zambia/);
    assert.match(contact.textContent || '', /776 070 758/);
    assert.match(contact.textContent || '', /Eliahmadz@icloud\.com/i);
    assert.ok(contact.querySelector('a[href^="tel:"]'));
    assert.ok(contact.querySelector('a[href^="mailto:"]'));
    assert.ok(contact.querySelector('a[href^="https://wa.me/"]'));
    assert.doesNotMatch(doc.querySelector('#root')?.textContent || '', /Opening the store/);
    assert.ok(doc.querySelector('#shop noscript'));
  } finally { dom.window.close(); }
});
