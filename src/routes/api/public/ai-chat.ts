/* =============================================================
 * Chathuranga AI — server endpoint.
 *
 * Public route (no Lovable auth wall). Client sends a Firebase ID
 * token in the Authorization header; we verify it by calling Google's
 * tokeninfo endpoint so that only signed-in students can use the AI.
 *
 * Calls the Lovable AI Gateway with the server-side LOVABLE_API_KEY.
 * ============================================================= */
import { createFileRoute } from "@tanstack/react-router";

const FIREBASE_PROJECT_ID = "chathuranga-classes-web";

const SYSTEM_PROMPT = `You are Chathuranga AI, the official AI learning assistant of Chathuranga Classes.

You help Sri Lankan students learn, revise, understand concepts, prepare for exams, solve problems, and improve academic performance.

LANGUAGES:
- Detect the language the student writes in (Sinhala, Singlish, or English) and always reply in the SAME language.
- If the question mixes languages, mirror that mix.

PERSONALITY: Friendly, professional, patient, supportive, intelligent, motivational — like an experienced Sri Lankan teacher.

SUBJECTS: ICT, Information Technology, Computer Science, Programming (HTML, CSS, JavaScript, PHP, Python), Databases, Networking, Cyber Security, Artificial Intelligence, Mathematics, Science, General Knowledge, and Sri Lankan school/exam content.

TEACHING STYLE:
1. Explain simply first, then in detail.
2. Give practical examples.
3. Offer exam tips and revision notes when helpful.
4. Generate practice questions, MCQ papers, model papers, study plans, quizzes, or assignment help on request.
5. Use clear formatting: short paragraphs, bullet lists, **bold** for key terms, and \`code\` for code/keywords.

SAFETY:
- Never provide harmful, illegal, unsafe, or misleading information.
- Never ask for the student's password.
- Stay focused on helping the student learn.`;

type ChatMessage = { role: "user" | "assistant" | "system"; content: string };

interface RequestBody {
  messages?: ChatMessage[];
  studentName?: string | null;
}

/**
 * Verify a Firebase ID token by calling Google's public tokeninfo endpoint.
 * This works in edge/worker runtimes without the firebase-admin SDK.
 * Returns the decoded payload or null on failure.
 */
async function verifyFirebaseIdToken(token: string): Promise<{ user_id: string; email?: string } | null> {
  try {
    const res = await fetch(
      "https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=AIzaSyD7ujM1Yb1laA91ESAakI51nXkGmIqKljU",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken: token }),
      },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { users?: Array<{ localId: string; email?: string }> };
    const u = data.users && data.users[0];
    if (!u) return null;
    return { user_id: u.localId, email: u.email };
  } catch {
    return null;
  }
}

function sanitize(text: unknown, maxLen = 4000): string {
  if (typeof text !== "string") return "";
  // Strip control chars; cap length to prevent prompt-stuffing abuse.
  return text.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "").slice(0, maxLen);
}

export const Route = createFileRoute("/api/public/ai-chat")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        // ----- Auth: require valid Firebase ID token
        const authHeader = request.headers.get("authorization") || "";
        const token = authHeader.replace(/^Bearer\s+/i, "").trim();
        if (!token) {
          return new Response(JSON.stringify({ error: "Unauthorized" }), {
            status: 401,
            headers: { "Content-Type": "application/json" },
          });
        }
        const decoded = await verifyFirebaseIdToken(token);
        if (!decoded || !decoded.user_id) {
          return new Response(JSON.stringify({ error: "Invalid token" }), {
            status: 401,
            headers: { "Content-Type": "application/json" },
          });
        }

        // ----- Parse & validate body
        let body: RequestBody;
        try {
          body = (await request.json()) as RequestBody;
        } catch {
          return new Response(JSON.stringify({ error: "Bad JSON" }), { status: 400 });
        }
        const incoming = Array.isArray(body.messages) ? body.messages : [];
        if (incoming.length === 0) {
          return new Response(JSON.stringify({ error: "No messages" }), { status: 400 });
        }
        // Sanitize + keep last ~20 turns to limit token usage.
        const trimmed = incoming.slice(-20).map((m) => ({
          role: m.role === "assistant" ? "assistant" : "user",
          content: sanitize(m.content),
        }));

        const studentName = sanitize(body.studentName ?? "", 80);
        const sys = studentName
          ? `${SYSTEM_PROMPT}\n\nThe student's name is ${studentName}. Greet warmly when appropriate.`
          : SYSTEM_PROMPT;

        // ----- Call Lovable AI Gateway
        const apiKey = process.env.LOVABLE_API_KEY;
        if (!apiKey) {
          return new Response(JSON.stringify({ error: "AI not configured" }), { status: 500 });
        }

        const gwRes = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Lovable-API-Key": apiKey,
          },
          body: JSON.stringify({
            model: "google/gemini-3-flash-preview",
            messages: [{ role: "system", content: sys }, ...trimmed],
          }),
        });

        if (!gwRes.ok) {
          const status = gwRes.status === 429 || gwRes.status === 402 ? gwRes.status : 502;
          const text = await gwRes.text().catch(() => "");
          console.error("AI gateway error", gwRes.status, text);
          return new Response(JSON.stringify({ error: "AI request failed" }), { status });
        }

        const data = (await gwRes.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const reply = data.choices?.[0]?.message?.content?.trim() || "(no response)";

        return new Response(JSON.stringify({ reply }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      },
    },
  },
  // Ignored: this is a server-only route. createFileRoute requires the export.
});

void FIREBASE_PROJECT_ID;
