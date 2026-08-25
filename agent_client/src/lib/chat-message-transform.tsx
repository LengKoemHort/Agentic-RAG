import { ChatMessage } from "@/types/message-type";
import { extractSuggestions } from "./suggestion-utils";

function buildVoicePlaybackUrl(
  voiceFileUrl: string | undefined,
  _apiBaseUrl?: string
): string | undefined {
  if (!voiceFileUrl || typeof voiceFileUrl !== "string") {
    return undefined;
  }

  const trimmedVoiceUrl = voiceFileUrl.trim();
  if (!trimmedVoiceUrl) {
    return undefined;
  }

  let normalizedPath = trimmedVoiceUrl;

  try {
    const parsed = new URL(normalizedPath);
    normalizedPath = parsed.pathname;
  } catch {
    if (!normalizedPath.startsWith("/")) {
      normalizedPath = `/${normalizedPath}`;
    }
  }

  if (normalizedPath.startsWith("/voice_inputs/")) {
    normalizedPath = `/media/protected${normalizedPath}`;
  } else if (normalizedPath.startsWith("/media/voice_inputs/")) {
    normalizedPath = normalizedPath.replace(
      "/media/voice_inputs/",
      "/media/protected/voice_inputs/"
    );
  }

  return normalizedPath;
}

function withReferenceHtml(reference: any) {
  if (!reference || typeof reference !== "object") return reference;
  const html = typeof reference.html === "string" ? reference.html : "";
  return { ...reference, html };
}

function formatPageDisplay(pages?: unknown, page?: unknown): string {
  const pageList = Array.isArray(pages)
    ? pages.map((p) => Number(p)).filter((p) => Number.isFinite(p))
    : [];
  if (pageList.length > 0) {
    return `page ${pageList.join(",")}`;
  }
  const onePage = Number(page);
  return Number.isFinite(onePage) ? `page ${onePage}` : "N/A";
}

export default function transformBackendMessage(
  msg: any,
  existingUserMessage?: ChatMessage
): ChatMessage[] {
  const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL;

  const isVoiceInput = msg.input_data?.input_type === "voice";
  const voiceFileUrl = msg.input_data?.voice_file;
  const transcribedText = msg.input_data?.content || msg.question;

  const constructedVoiceUrl = isVoiceInput
    ? buildVoicePlaybackUrl(voiceFileUrl, API_BASE_URL)
    : undefined;

  // Build user message
  const userMsg: ChatMessage = {
    id: `${msg.id}-q`,
    sender: "user",
    content: isVoiceInput ? "" : msg.question,
    timestamp: new Date(msg.created_at).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    }),
    isVoice: isVoiceInput,
    voiceUrl: constructedVoiceUrl,
    voiceDuration:
      existingUserMessage?.voiceDuration ||
      msg.input_data?.voice_duration ||
      undefined,
  };

  const answer = msg.answer;
  const messageSuggestions = extractSuggestions(msg);
  const NO_DOCUMENT_MESSAGE = "No relevant information found. Please try again.";

  // PRIORITY 1: combined_answer at top-level
  if (msg.combined_answer && typeof msg.combined_answer === "string" && msg.combined_answer.trim()) {
    const botMsg: ChatMessage = {
      id: `${msg.id}-a`,
      sender: "bot",
      content: msg.combined_answer,
      combinedAnswer: msg.combined_answer,
      timestamp: userMsg.timestamp,
      hasReferences: true,
      documentReferences: msg.document_references || undefined,
      suggestions: messageSuggestions,
    };
    return [userMsg, botMsg];
  }

  // Handle when answer is already an array
  if (Array.isArray(answer) && answer.length > 0) {
    const messages: ChatMessage[] = [userMsg];

    answer.forEach((item: any, index: number) => {
      const botMsg: ChatMessage = {
        id: `${msg.id}-a-${index}`,
        sender: "bot",
        content: item.text || "",
        timestamp: userMsg.timestamp,
        fileName: item.file_name,
        fileUrl: item.file_name
          ? `${API_BASE_URL}/media/protected/documents/${item.file_name}`
          : undefined,
        docId: item.doc_id || item.file_id,
        published_date: item.published_date || undefined,
        fileType: item.file_name ? item.file_name.split('.').pop()?.toLowerCase() : undefined,
        hasReferences: !!item.document_reference,
        documentReferences: item.document_reference ? [withReferenceHtml(item.document_reference)] : undefined,
        suggestions: index === 0 ? messageSuggestions : undefined,
      };
      messages.push(botMsg);
    });

    return messages;
  }

  // Handle backend response format with JSON decoding
  if (answer && typeof answer === "string") {
    try {
      const parsedAnswer = JSON.parse(answer);
      const parsedSuggestions = extractSuggestions(parsedAnswer) || messageSuggestions;

      // JSON array format
      if (parsedAnswer && Array.isArray(parsedAnswer)) {
        let combinedContent = parsedAnswer.map((item: any) => item.text || "").join("\n\n");

        const hasHtmlRows = parsedAnswer.some((item: any) => item.html_table_row);
        if (hasHtmlRows) {
          const rows = parsedAnswer.map((item: any) => item.html_table_row || `<tr><td>${(item.text || "").replace(/</g, "&lt;")}</td></tr>`).join('');
          combinedContent = `<div class="overflow-x-auto"><table class="generated-table">${rows}</table></div>`;
        }

        const firstItem = parsedAnswer[0] || {};
        const fileName = firstItem.file_name;
        const fileExtension = fileName ? fileName.split('.').pop()?.toLowerCase() : undefined;

        const botMsg: ChatMessage = {
          id: `${msg.id}-a`,
          sender: "bot",
          content: combinedContent,
          timestamp: userMsg.timestamp,
          fileName: fileName,
          fileUrl: fileName
            ? `${API_BASE_URL}/media/protected/documents/${fileName}`
            : undefined,
          docId: firstItem.doc_id,
          published_date: firstItem.published_date || undefined,
          fileType: fileExtension,
          hasReferences: parsedAnswer.length > 0 &&
            !combinedContent.includes("No relevant information found") &&
            !combinedContent.includes("ឯកសារមិនមានព័ត៌មានពាក់ព័ន្ធនឹងចម្លើយសំណួររបស់អ្នក"),
          suggestions: parsedSuggestions,
        };
        return [userMsg, botMsg];
      }

      // Object format with answers and document_references
      if (parsedAnswer && typeof parsedAnswer === "object" && parsedAnswer.answers) {
        // PRIORITY 1: combined_answer from parsed object
        if (parsedAnswer.combined_answer && typeof parsedAnswer.combined_answer === "string" && parsedAnswer.combined_answer.trim()) {
          const botMsg: ChatMessage = {
            id: `${msg.id}-a`,
            sender: "bot",
            content: parsedAnswer.combined_answer,
            combinedAnswer: parsedAnswer.combined_answer,
            timestamp: userMsg.timestamp,
            hasReferences: true,
            documentReferences: (parsedAnswer.document_references || msg.document_references || []).map((ref: any) =>
              withReferenceHtml(ref)
            ),
            suggestions: parsedSuggestions,
          };
          return [userMsg, botMsg];
        }

        // html_table_row entries → single HTML table
        const answersArr = parsedAnswer.answers || [];
        const hasHtmlRows = Array.isArray(answersArr) && answersArr.some((a: any) => a.html_table_row);
        if (hasHtmlRows) {
          const rows = answersArr.map((a: any) => a.html_table_row || `<tr><td>${(a.text || "").replace(/</g, "&lt;")}</td></tr>`).join('');
          const tableHtml = `<div class="overflow-x-auto"><table class="generated-table">${rows}</table></div>`;
          const firstItem = answersArr[0] || {};
          const fileName = firstItem.file_name;
          const fileExtension = fileName ? fileName.split('.').pop()?.toLowerCase() : undefined;
          const botMsg: ChatMessage = {
            id: `${msg.id}-a`,
            sender: "bot",
            content: tableHtml,
            timestamp: userMsg.timestamp,
            fileName: fileName,
            fileUrl: fileName ? `${API_BASE_URL}/media/protected/documents/${fileName}` : undefined,
            docId: firstItem.doc_id,
            published_date: firstItem.published_date || undefined,
            fileType: fileExtension,
            hasReferences: true,
            documentReferences: parsedAnswer.document_references || msg.document_references || undefined,
            suggestions: parsedSuggestions,
          };
          return [userMsg, botMsg];
        }

        // Separate message per answer
        if (Array.isArray(parsedAnswer.answers) && parsedAnswer.answers.length > 0) {
          const messages: ChatMessage[] = [userMsg];

          parsedAnswer.answers.forEach((answer: any, index: number) => {
            let documentReferences: any[] = [];

            if (Array.isArray(parsedAnswer.document_references) && parsedAnswer.document_references[index]) {
              documentReferences = [withReferenceHtml(parsedAnswer.document_references[index])];
            } else if (answer.document_reference) {
              const answerDocRef = withReferenceHtml(answer.document_reference);
              documentReferences = [{
                ...answerDocRef,
                doc_id: answerDocRef.doc_id,
                file_name: answerDocRef.file_name,
                file_url: answerDocRef.file_url,
                chunks_count: 1,
                max_score: answer.score || 0.5,
                scores_str: answer.score ? answer.score.toFixed(2) : '0.50',
                pages: Array.isArray(answerDocRef.pages)
                  ? answerDocRef.pages
                  : (answerDocRef.page ? [answerDocRef.page] : []),
                page_display: formatPageDisplay(answerDocRef.pages, answerDocRef.page),
                html: answerDocRef.html || "",
              }];
            }

            const botMsg: ChatMessage = {
              id: `${msg.id}-a-${index}`,
              sender: "bot",
              content: answer.text || "",
              timestamp: userMsg.timestamp,
              fileName: answer.file_name,
              fileUrl: answer.file_name
                ? `${API_BASE_URL}/media/protected/documents/${answer.file_name}`
                : undefined,
              docId: answer.doc_id,
              published_date: answer.published_date || undefined,
              fileType: answer.file_name ? answer.file_name.split('.').pop()?.toLowerCase() : undefined,
              hasReferences: documentReferences.length > 0,
              documentReferences: documentReferences,
              suggestions: index === 0 ? parsedSuggestions : undefined,
            };
            messages.push(botMsg);
          });

          return messages;
        }
      }

      // Simple string response
      if (typeof parsedAnswer === "string") {
        const botMsg: ChatMessage = {
          id: `${msg.id}-a`,
          sender: "bot",
          content: parsedAnswer,
          timestamp: userMsg.timestamp,
          hasReferences: parsedAnswer !== NO_DOCUMENT_MESSAGE,
        };
        return [userMsg, botMsg];
      }
    } catch {
      // JSON parsing failed — fall through to plain string handling
    }
  }

  // Fallback: plain string or array
  if ((answer && Array.isArray(answer)) || (typeof answer === "string" && answer.trim() !== "")) {
    let combinedContent = "";
    let fileName = "";
    let docId = "";
    let published_date = "";
    let hasReferences = false;

    if (Array.isArray(answer)) {
      combinedContent = answer.map(item => item.text || item.answer || "").join("\n\n");
      const firstItem = answer[0] || {};
      fileName = firstItem.file_name;
      docId = firstItem.file_id || firstItem.doc_id;
      published_date = firstItem.published_date || undefined;
      hasReferences = answer.length > 0 &&
        !combinedContent.includes("No relevant information found") &&
        !combinedContent.includes("ឯកសារមិនមានព័ត៌មានពាក់ព័ន្ធនឹងចម្លើយសំណួររបស់អ្នក");
    } else {
      combinedContent = answer;
      hasReferences = answer !== NO_DOCUMENT_MESSAGE;
    }

    const botMsg: ChatMessage = {
      id: `${msg.id}-a`,
      sender: "bot",
      content: combinedContent,
      timestamp: userMsg.timestamp,
      fileName: fileName,
      fileUrl: fileName
        ? `${API_BASE_URL}/media/protected/documents/${fileName}`
        : undefined,
      docId: docId,
      published_date: published_date,
      hasReferences: hasReferences,
      documentReferences: msg.document_references || undefined,
      suggestions: messageSuggestions,
    };
    return [userMsg, botMsg];
  }

  // Only user message (e.g., waiting for bot)
  return [userMsg];
}
