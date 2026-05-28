const CONFIG = {
  targetCompany: 'Alba-Terrakotta Kft',
  invoiceKeyword: 'Számla',
  excludedSubjectText: 'Megrendelés érkezett',
  forwardTo: 'albaterrakottakft-4941@inbox.wise.com',
  triggerMinutes: 30,
  ocrLanguage: 'hu',
  maxSearchThreads: 100,
  processedIdLimit: 1000,
};

const PROP_START_AT_MS = 'START_AT_MS';
const PROP_LAST_RUN_MS = 'LAST_RUN_MS';
const PROP_PROCESSED_IDS = 'PROCESSED_IDS';

function setup() {
  const props = PropertiesService.getScriptProperties();
  const nowMs = Date.now();

  if (!props.getProperty(PROP_START_AT_MS)) {
    props.setProperty(PROP_START_AT_MS, String(nowMs));
  }
  if (!props.getProperty(PROP_LAST_RUN_MS)) {
    props.setProperty(PROP_LAST_RUN_MS, String(nowMs));
  }

  ScriptApp.getProjectTriggers()
    .filter(trigger => trigger.getHandlerFunction() === 'processNewInvoiceEmails')
    .forEach(trigger => ScriptApp.deleteTrigger(trigger));

  ScriptApp.newTrigger('processNewInvoiceEmails')
    .timeBased()
    .everyMinutes(CONFIG.triggerMinutes)
    .create();

  console.log('Setup complete. Future runs will process only newly arrived PDF emails.');
}

function processNewInvoiceEmails() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) {
    console.log('Another run is already active. Skipping this run.');
    return;
  }

  try {
    const props = PropertiesService.getScriptProperties();
    const startAtMs = Number(props.getProperty(PROP_START_AT_MS) || Date.now());
    const lastRunMs = Number(props.getProperty(PROP_LAST_RUN_MS) || startAtMs);
    const runUntilMs = Date.now();
    const processedIds = loadProcessedIds_(props);

    const messages = findCandidateMessages_(lastRunMs)
      .filter(message => {
        const messageMs = message.getDate().getTime();
        return messageMs > startAtMs &&
          messageMs > lastRunMs &&
          messageMs <= runUntilMs &&
          !processedIds.has(message.getId());
      })
      .sort((a, b) => a.getDate().getTime() - b.getDate().getTime());

    let forwardedCount = 0;
    let checkedCount = 0;

    for (const message of messages) {
      if (subjectContainsExcludedText_(message)) {
        rememberProcessedId_(processedIds, message.getId());
        checkedCount++;
        console.log('Skipped order email "%s".', message.getSubject());
        continue;
      }

      const attachments = message.getAttachments({
        includeInlineImages: false,
        includeAttachments: true,
      });
      const pdfs = attachments.filter(isPdfAttachment_);

      if (pdfs.length === 0) {
        rememberProcessedId_(processedIds, message.getId());
        checkedCount++;
        continue;
      }

      let isForTargetCompany = false;
      try {
        isForTargetCompany = pdfs.some(pdf => pdfContainsRequiredInvoiceTerms_(pdf));
      } catch (err) {
        if (err && err.name === 'OcrRateLimitError') {
          console.log('OCR quota limit reached. This message will be retried on a later scheduled run.');
          break;
        }
        throw err;
      }

      if (isForTargetCompany) {
        message.forward(CONFIG.forwardTo, {
          attachments: attachments,
        });
        forwardedCount++;
        console.log('Forwarded message "%s" from %s', message.getSubject(), message.getFrom());
      }

      rememberProcessedId_(processedIds, message.getId());
      checkedCount++;
    }

    props.setProperty(PROP_PROCESSED_IDS, JSON.stringify(Array.from(processedIds)));
    props.setProperty(PROP_LAST_RUN_MS, String(runUntilMs));
    console.log('Checked %s new message(s), forwarded %s.', checkedCount, forwardedCount);
  } finally {
    lock.releaseLock();
  }
}

function findCandidateMessages_(lastRunMs) {
  const afterDate = new Date(lastRunMs - 24 * 60 * 60 * 1000);
  const query = 'has:attachment filename:pdf after:' + formatGmailDate_(afterDate);
  const messages = [];
  let start = 0;

  while (start < CONFIG.maxSearchThreads) {
    const threads = GmailApp.search(query, start, 50);
    if (threads.length === 0) {
      break;
    }

    for (const thread of threads) {
      for (const message of thread.getMessages()) {
        messages.push(message);
      }
    }

    start += threads.length;
  }

  return messages;
}

function pdfContainsRequiredInvoiceTerms_(pdf) {
  const directText = safeDirectPdfText_(pdf);
  if (containsRequiredInvoiceTerms_(directText)) {
    return true;
  }

  const ocrText = safeOcrPdfText_(pdf);
  return containsRequiredInvoiceTerms_(ocrText);
}

function safeDirectPdfText_(pdf) {
  try {
    return pdf.getDataAsString('UTF-8') || '';
  } catch (err) {
    console.log('Direct PDF text read failed for %s: %s', pdf.getName(), err.message);
    return '';
  }
}

function safeOcrPdfText_(pdf) {
  let docId = null;

  try {
    const resource = {
      title: 'tmp-invoice-ocr-' + Date.now() + '-' + sanitizeFileName_(pdf.getName()),
    };
    const file = Drive.Files.insert(resource, pdf.copyBlob(), {
      convert: true,
      ocr: true,
      ocrLanguage: CONFIG.ocrLanguage,
    });

    docId = file.id;
    Utilities.sleep(1500);
    return DocumentApp.openById(docId).getBody().getText() || '';
  } catch (err) {
    console.log('OCR failed for %s: %s', pdf.getName(), err.message);
    if (isOcrRateLimitError_(err)) {
      const quotaErr = new Error(err.message);
      quotaErr.name = 'OcrRateLimitError';
      throw quotaErr;
    }
    return '';
  } finally {
    if (docId) {
      try {
        DriveApp.getFileById(docId).setTrashed(true);
      } catch (cleanupErr) {
        console.log('Could not trash temporary OCR document %s: %s', docId, cleanupErr.message);
      }
    }
  }
}

function isOcrRateLimitError_(err) {
  return /rate limit|quota|too many requests/i.test(String((err && err.message) || err || ''));
}

function isPdfAttachment_(attachment) {
  const name = (attachment.getName() || '').toLowerCase();
  const contentType = (attachment.getContentType() || '').toLowerCase();
  return contentType === 'application/pdf' || name.endsWith('.pdf');
}

function subjectContainsExcludedText_(message) {
  return normalizeText_(message.getSubject()).indexOf(normalizeText_(CONFIG.excludedSubjectText)) !== -1;
}

function containsRequiredInvoiceTerms_(text) {
  const normalizedText = normalizeText_(text);
  return normalizedText.indexOf(normalizeText_(CONFIG.targetCompany)) !== -1 &&
    normalizedText.indexOf(normalizeText_(CONFIG.invoiceKeyword)) !== -1;
}

function normalizeText_(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function loadProcessedIds_(props) {
  try {
    return new Set(JSON.parse(props.getProperty(PROP_PROCESSED_IDS) || '[]'));
  } catch (err) {
    console.log('Processed ID list was invalid. Starting a fresh list.');
    return new Set();
  }
}

function rememberProcessedId_(processedIds, id) {
  processedIds.add(id);

  while (processedIds.size > CONFIG.processedIdLimit) {
    processedIds.delete(processedIds.values().next().value);
  }
}

function formatGmailDate_(date) {
  return Utilities.formatDate(date, Session.getScriptTimeZone(), 'yyyy/MM/dd');
}

function sanitizeFileName_(name) {
  return String(name || 'invoice.pdf').replace(/[^\w.-]+/g, '_').slice(0, 80);
}
