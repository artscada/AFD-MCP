import { describe, expect, it } from "vitest";
import { detectOperitPermissionPrompt } from "../src/operit-permission-prompt.js";

describe("detectOperitPermissionPrompt", () => {
  it("detects the Operit permission dialog from stable Russian labels", () => {
    const xml = `
      <hierarchy>
        <node text="Запрос разрешения" />
        <node text="AI Assistant запрашивает выполнение следующей операции" />
        <node text="Запрошенная операция" />
        <node text="system_tools:list_installed_apps" />
        <node text="Используемый инструмент" />
        <node text="system_tools:list_installed_apps" />
        <node text="Позволить" />
        <node text="Всегда разрешать" />
      </hierarchy>
    `;

    const result = detectOperitPermissionPrompt(xml);

    expect(result.blocked).toBe(true);
    expect(result.matchedMarkers).toContain("Запрос разрешения");
    expect(result.matchedMarkers).toContain("Позволить");
  });

  it("matches expected operations even when Operit wraps the id across lines", () => {
    const xml = `
      <hierarchy>
        <node text="Запрос разрешения" />
        <node text="Запрошенная операция" />
        <node text="system_tools:list_instal led_apps" />
        <node text="Используемый инструмент" />
      </hierarchy>
    `;

    const result = detectOperitPermissionPrompt(xml, "system_tools:list_installed_apps");

    expect(result.blocked).toBe(true);
    expect(result.matchedExpectedOperation).toBe(true);
  });

  it("does not flag ordinary app screens without permission dialog markers", () => {
    const xml = `
      <hierarchy>
        <node text="Calendar" />
        <node text="май" />
        <node text="Добавить подробное событие" />
      </hierarchy>
    `;

    const result = detectOperitPermissionPrompt(xml);

    expect(result.blocked).toBe(false);
    expect(result.matchedMarkers).toHaveLength(0);
  });
});
