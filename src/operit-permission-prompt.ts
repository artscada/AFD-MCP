const PROMPT_MARKERS = [
  "Запрос разрешения",
  "AI Assistant запрашивает выполнение следующей операции",
  "AI Assistant запрашивает",
  "Запрошенная операция",
  "Используемый инструмент",
  "Позволить",
  "Позволить всегда",
  "Отрицать",
  "Разрешить всегда",
  "Всегда разрешать",
  "Allow always",
  "Permission request",
  "Requested operation",
  "Tool in use",
];

export interface OperitPermissionPromptDetection {
  blocked: boolean;
  matchedMarkers: string[];
  matchedExpectedOperation: boolean;
}

export function detectOperitPermissionPrompt(xmlText: string, expectedOperation?: string): OperitPermissionPromptDetection {
  const normalized = normalizeForSearch(xmlText);
  const compact = compactForSearch(xmlText);
  const matchedMarkers = PROMPT_MARKERS.filter((marker) => normalized.includes(normalizeForSearch(marker)));
  const titleMatched = matchedMarkers.some((marker) => normalizeForSearch(marker) === normalizeForSearch("Запрос разрешения"))
    || matchedMarkers.some((marker) => normalizeForSearch(marker) === normalizeForSearch("Permission request"));
  const hasAssistantPrompt = matchedMarkers.some((marker) => normalizeForSearch(marker) === normalizeForSearch("AI Assistant запрашивает выполнение следующей операции"))
    || matchedMarkers.some((marker) => normalizeForSearch(marker) === normalizeForSearch("AI Assistant запрашивает"));
  const hasOperationLabel = matchedMarkers.some((marker) => normalizeForSearch(marker) === normalizeForSearch("Запрошенная операция"))
    || matchedMarkers.some((marker) => normalizeForSearch(marker) === normalizeForSearch("Requested operation"));
  const hasToolLabel = matchedMarkers.some((marker) => normalizeForSearch(marker) === normalizeForSearch("Используемый инструмент"))
    || matchedMarkers.some((marker) => normalizeForSearch(marker) === normalizeForSearch("Tool in use"));
  const operationMatched = expectedOperation ? compact.includes(compactForSearch(expectedOperation)) : false;
  const hasToolOperationToken = /[a-z_]+:[a-z_]+/.test(compact);

  // Operit splits operation ids like system_tools:list_installed_apps across lines in some dialogs,
  // so we combine stable labels with a whitespace-insensitive token check.
  const blocked = titleMatched && (
    matchedMarkers.length >= 3
    || operationMatched
    || (hasAssistantPrompt && hasOperationLabel && hasToolLabel)
    || (hasToolOperationToken && (hasAssistantPrompt || hasOperationLabel || hasToolLabel))
  );

  return {
    blocked,
    matchedMarkers,
    matchedExpectedOperation: operationMatched,
  };
}

function normalizeForSearch(value: string): string {
  return value
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function compactForSearch(value: string): string {
  return value
    .toLowerCase()
    .replace(/\s+/g, "")
    .trim();
}
