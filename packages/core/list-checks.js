(function initPilotChecks(root, factory) {
  root.PilotChecks = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function pilotChecksFactory() {
  "use strict";

  const STATUS = Object.freeze({
    PASS: "pass",
    FAIL: "fail",
    HUMAN: "human",
  });

  function normalizeText(value) {
    return String(value ?? "").replace(/\r\n?/g, "\n").normalize("NFKC");
  }

  function cleanEntryText(value) {
    return value
      .trim()
      .replace(/^[*_`\s]+/, "")
      .replace(/[*_`\s]+$/, "")
      .trim();
  }

  function parseNumberedEntries(response) {
    const lines = normalizeText(response)
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);

    return lines.map((line) => {
      const match = line.match(/^(\d+)[.)]\s+(.+)$/u);
      if (!match) {
        return {
          raw: line,
          number: null,
          text: cleanEntryText(line),
          numbered: false,
        };
      }
      return {
        raw: line,
        number: Number.parseInt(match[1], 10),
        text: cleanEntryText(match[2]),
        numbered: true,
      };
    });
  }

  function countWords(text) {
    const cleaned = cleanEntryText(text);
    return cleaned ? cleaned.split(/\s+/u).length : 0;
  }

  function makeCheck(id, label, status, expected, observed) {
    return { id, label, status, expected, observed };
  }

  function checkListResponse(response, rules) {
    const expectedCount = Number(rules.count);
    const maxWords = Number(rules.maxWords);
    const entries = parseNumberedEntries(response);
    const numberedEntries = entries.filter((entry) => entry.numbered);
    const actualCount = entries.length;
    const sequence = numberedEntries.map((entry) => entry.number);
    const expectedSequence = Array.from({ length: expectedCount }, (_, index) => index + 1);
    const numbersMatch =
      numberedEntries.length === expectedCount &&
      sequence.length === expectedCount &&
      expectedSequence.every((number, index) => sequence[index] === number) &&
      entries.every((entry) => entry.numbered && entry.text.length > 0);

    const tooLong = entries
      .map((entry, index) => ({
        position: index + 1,
        words: countWords(entry.text),
        text: entry.text,
      }))
      .filter((entry) => entry.words > maxWords);

    const checks = [
      makeCheck(
        "count",
        `Hay ${expectedCount} nombres`,
        actualCount === expectedCount ? STATUS.PASS : STATUS.FAIL,
        `${expectedCount} entradas`,
        `${actualCount} entradas`
      ),
      makeCheck(
        "max-words",
        `Todos tienen ${maxWords} palabras o menos`,
        entries.length > 0 && tooLong.length === 0 ? STATUS.PASS : STATUS.FAIL,
        `Máximo ${maxWords} por nombre`,
        entries.length === 0
          ? "No hay entradas que revisar"
          : tooLong.length === 0
            ? `Máximo observado: ${Math.max(...entries.map((entry) => countWords(entry.text)))}`
            : `${tooLong.length} nombre(s) superan el máximo: ${tooLong
                .map((entry) => `#${entry.position} (${entry.words})`)
                .join(", ")}`
      ),
      makeCheck(
        "numbering",
        `La lista está numerada del 1 al ${expectedCount}`,
        numbersMatch ? STATUS.PASS : STATUS.FAIL,
        expectedSequence.join(", "),
        entries.length === 0 ? "Sin entradas" : sequence.length > 0 ? sequence.join(", ") : "Sin numeración válida"
      ),
      makeCheck(
        "style-review",
        "La utilidad y el estilo",
        STATUS.HUMAN,
        "Revisión humana",
        "Decide tú si los nombres sirven para tu objetivo"
      ),
    ];

    return {
      entries,
      checks,
      summary: {
        passed: checks.filter((check) => check.status === STATUS.PASS).length,
        failed: checks.filter((check) => check.status === STATUS.FAIL).length,
        human: checks.filter((check) => check.status === STATUS.HUMAN).length,
      },
    };
  }

  function compileBrief(rules) {
    const purpose = String(rules.purpose ?? "").trim().replace(/\s+/g, " ");
    const count = Number(rules.count);
    const maxWords = Number(rules.maxWords);
    return `Escribe exactamente ${count} nombres en español para ${purpose}. Cada nombre debe tener como máximo ${maxWords} palabras. Devuelve solo una lista numerada del 1 al ${count}, sin explicaciones.`;
  }

  function compileRepair(response, rules) {
    const result = checkListResponse(response, rules);
    const failed = result.checks.filter((check) => check.status === STATUS.FAIL);
    if (failed.length === 0) {
      return "";
    }

    const failures = failed
      .map((check) => `- ${check.label}: esperado ${check.expected}; observado ${check.observed}.`)
      .join("\n");
    const preserved = result.entries
      .filter((entry) => entry.numbered && countWords(entry.text) <= Number(rules.maxWords))
      .map((entry) => entry.text)
      .filter(Boolean);

    return [
      "Corrige la lista anterior siguiendo estas observaciones:",
      failures,
      "",
      `Devuelve exactamente ${rules.count} nombres en español para ${String(rules.purpose).trim()}, con un máximo de ${rules.maxWords} palabras por nombre y numerados del 1 al ${rules.count}, sin explicaciones.`,
      preserved.length > 0
        ? `Conserva los nombres que ya cumplen si siguen siendo adecuados: ${preserved.join("; ")}.`
        : "Sustituye las entradas que no cumplen y no añadas comentarios.",
    ].join("\n");
  }

  return Object.freeze({
    STATUS,
    normalizeText,
    parseNumberedEntries,
    countWords,
    checkListResponse,
    compileBrief,
    compileRepair,
  });
});
