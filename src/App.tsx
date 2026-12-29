import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react'

type ChatMessage = {
  id: string;
  text: string;
  direction: "outgoing" | "incoming";
  time: Date;
  failed?: boolean;
};

type GreenApiCredentials = {
  instanceId: string;
  token: string;
};

type Notification = {
  receiptId: number;
  body?: {
    typeWebhook?: string;
    idMessage?: string;
    timestamp?: number;
    senderData?: { chatId?: string };
    messageData?: {
      typeMessage?: string;
      textMessageData?: { textMessage?: string };
    };
  };
};

const api = async <T,>(
  method: string,
  credentials: GreenApiCredentials,
  body?: unknown,
  httpMethod?: "GET" | "POST" | "DELETE",
): Promise<T> => {
  const response = await fetch(`/api/${method}`, {
    method: httpMethod || (body ? "POST" : "GET"),
    headers: {
      "X-Green-API-Instance-ID": credentials.instanceId.trim(),
      "X-Green-API-Token": credentials.token.trim(),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const result = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(
      result?.message || result?.error || `Ошибка API (${response.status})`,
    );
  }
  return result as T;
};

function App() {
  const [isConnected, setIsConnected] = useState(false);
  const [instanceId, setInstanceId] = useState("");
  const [apiToken, setApiToken] = useState("");
  const [searchType, setSearchType] = useState<"phone" | "username">("phone");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [username, setUsername] = useState("");
  const [chatId, setChatId] = useState("");
  const [messageText, setMessageText] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [error, setError] = useState("");
  const [isSending, setIsSending] = useState(false);
  const messageListRef = useRef<HTMLDivElement>(null);
  const currentChatId = useRef("");
  const credentials = { instanceId, token: apiToken };

  const connect = useCallback(async () => {
    setError("");
    if (!instanceId.trim() || !apiToken.trim()) {
      setError("Введите ID инстанса и API Token");
      return;
    }
    try {
      const result = await api<{ stateInstance?: string }>(
        "getStateInstance",
        credentials,
      );
      if (result.stateInstance !== "authorized") {
        throw new Error(
          `Инстанс не авторизован: ${result.stateInstance || "неизвестный статус"}`,
        );
      }
      setIsConnected(true);
    } catch (connectionError) {
      setIsConnected(false);
      setError(
        connectionError instanceof Error
          ? connectionError.message
          : "Не удалось подключиться",
      );
    }
  }, [instanceId, apiToken]);

  const openChat = async (event: FormEvent) => {
    event.preventDefault();
    const normalizedPhone = phoneNumber.replace(/\D/g, "");
    const normalizedUsername = username.trim().replace(/^@+/, "");
    if (searchType === "phone" && normalizedPhone.length < 7) {
      setError("Введите номер телефона в международном формате");
      return;
    }
    if (
      searchType === "username" &&
      !/^[a-zA-Z0-9_]{5,32}$/.test(normalizedUsername)
    ) {
      setError("Введите корректный Telegram username");
      return;
    }

    setError("");
    try {
      const searchData =
        searchType === "phone"
          ? { phoneNumber: Number(normalizedPhone), force: true }
          : { username: `@${normalizedUsername}`, force: true };
      const result = await api<{
        exist?: boolean;
        chatId?: string;
        username?: string;
      }>("checkAccount", credentials, searchData);
      if (!result.exist || !result.chatId) {
        throw new Error(
          "Аккаунт не найден. Проверьте username или попробуйте позже",
        );
      }
      currentChatId.current = result.chatId;
      setChatId(result.chatId);
      setMessages([]);
    } catch (chatError) {
      setError(
        chatError instanceof Error
          ? chatError.message
          : "Не удалось открыть чат",
      );
    }
  };

  const sendMessage = async (event: FormEvent) => {
    event.preventDefault();
    const text = messageText.trim();
    if (!text || !chatId || isSending) return;
    if (text.length > 4096) {
      setError("Сообщение не должно быть длиннее 4096 символов");
      return;
    }

    const localId = `local-${Date.now()}`;
    setMessages((current) => [
      ...current,
      {
        id: localId,
        text,
        direction: "outgoing",
        time: new Date(),
      },
    ]);
    setMessageText("");
    setIsSending(true);
    setError("");

    try {
      const result = await api<{ idMessage?: string }>(
        "sendMessage",
        credentials,
        { chatId, message: text },
      );
      setMessages((current) =>
        current.map((item) =>
          item.id === localId
            ? { ...item, id: result.idMessage || localId }
            : item,
        ),
      );
    } catch (sendError) {
      setMessages((current) =>
        current.map((item) =>
          item.id === localId ? { ...item, failed: true } : item,
        ),
      );
      setError(
        sendError instanceof Error
          ? sendError.message
          : "Не удалось отправить сообщение",
      );
    } finally {
      setIsSending(false);
    }
  };

  useEffect(() => {
    if (!isConnected || !chatId) return;

    let isActive = true;
    let timer: ReturnType<typeof setTimeout>;

    const receiveMessage = async () => {
      try {
        const notification = await api<Notification | null>(
          "receiveNotification",
          credentials,
        );

        if (notification) {
          const body = notification.body;
          const incomingText = body?.messageData?.textMessageData?.textMessage;

          if (
            body?.typeWebhook === "incomingMessageReceived" &&
            body.messageData?.typeMessage === "textMessage" &&
            body.senderData?.chatId === currentChatId.current &&
            typeof incomingText === "string"
          ) {
            setMessages((current) => {
              if (current.some((item) => item.id === body.idMessage))
                return current;

              return [
                ...current,
                {
                  id: body.idMessage || `incoming-${Date.now()}`,
                  text: incomingText,
                  direction: "incoming",
                  time: new Date((body.timestamp || Date.now() / 1000) * 1000),
                },
              ];
            });
          }

          await api(
            `deleteNotification/${notification.receiptId}`,
            credentials,
            undefined,
            "DELETE",
          );
        }
      } catch (receiveError) {
        if (isActive) {
          setError(
            receiveError instanceof Error
              ? receiveError.message
              : "Ошибка получения сообщений",
          );
        }
      } finally {
        if (isActive) timer = setTimeout(receiveMessage, 1500);
      }
    };

    void receiveMessage();

    return () => {
      isActive = false;
      clearTimeout(timer);
    };
  }, [isConnected, chatId, instanceId, apiToken]);

  useEffect(() => {
    messageListRef.current?.scrollTo({
      top: messageListRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages]);

  return (
    <main className="page">
      <header className="header">
        <h1>Сообщения</h1>
        <span className={isConnected ? "connection connected" : "connection"}>
          {isConnected ? "Подключено" : "Нет подключения"}
        </span>
      </header>

      <section className="chat-panel">
        {!chatId ? (
          <div className="new-chat">
            <h2>Новый чат</h2>
            <div className="credentials-fields">
              <label>
                GREEN_API_INSTANCE_ID
                <input
                  value={instanceId}
                  onChange={(event) => {
                    setInstanceId(event.target.value);
                    setIsConnected(false);
                  }}
                  placeholder="ID инстанса"
                  autoComplete="off"
                />
              </label>
              <label>
                GREEN_API_TOKEN
                <input
                  type="password"
                  value={apiToken}
                  onChange={(event) => {
                    setApiToken(event.target.value);
                    setIsConnected(false);
                  }}
                  placeholder="API Token Instance"
                  autoComplete="new-password"
                />
              </label>
            </div>
            <button
              className="connect-button"
              onClick={connect}
              disabled={!instanceId.trim() || !apiToken.trim()}
            >
              Подключиться
            </button>
            <div
              className="search-switch"
              role="group"
              aria-label="Способ поиска"
            >
              <button
                type="button"
                className={searchType === "phone" ? "selected" : ""}
                onClick={() => setSearchType("phone")}
              >
                По номеру
              </button>
              <button
                type="button"
                className={searchType === "username" ? "selected" : ""}
                onClick={() => setSearchType("username")}
              >
                По username
              </button>
            </div>
            <form onSubmit={openChat} className="phone-form">
              {searchType === "phone" ? (
                <input
                  value={phoneNumber}
                  onChange={(event) => setPhoneNumber(event.target.value)}
                  placeholder="79991234567"
                  inputMode="tel"
                  aria-label="Номер телефона"
                />
              ) : (
                <input
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  placeholder="@username"
                  aria-label="Telegram username"
                />
              )}
              <button type="submit" disabled={!isConnected}>
                Открыть чат
              </button>
            </form>
          </div>
        ) : (
          <>
            <div className="chat-header">
              <div>
                <h2>Telegram</h2>
                <span>{chatId}</span>
              </div>
              <button
                className="back-button"
                onClick={() => {
                  setChatId("");
                  currentChatId.current = "";
                  setMessages([]);
                }}
              >
                Другой чат
              </button>
            </div>
            <div className="messages" ref={messageListRef}>
              {messages.length === 0 && (
                <p className="empty-message">Сообщений пока нет</p>
              )}
              {messages.map((item) => (
                <div key={item.id} className={`message ${item.direction}`}>
                  <p>{item.text}</p>
                  <time>
                    {item.time.toLocaleTimeString("ru-RU", {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </time>
                  {item.failed && (
                    <span className="send-error">Не отправлено</span>
                  )}
                </div>
              ))}
            </div>
            <form className="message-form" onSubmit={sendMessage}>
              <textarea
                value={messageText}
                onChange={(event) => setMessageText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    event.currentTarget.form?.requestSubmit();
                  }
                }}
                placeholder="Сообщение"
                rows={1}
              />
              <button type="submit" disabled={!messageText.trim() || isSending}>
                Отправить
              </button>
            </form>
          </>
        )}
      </section>

      {error && (
        <div className="error" role="alert">
          {error}
          <button onClick={() => setError("")} aria-label="Закрыть">
            ×
          </button>
        </div>
      )}
    </main>
  );
}

export default App;
