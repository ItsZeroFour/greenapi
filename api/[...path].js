const GREEN_API_URL = "https://api.green-api.com";

export default async function handler(request, response) {
  const instanceId = request.headers["x-green-api-instance-id"];
  const apiToken = request.headers["x-green-api-token"];

  if (!instanceId || !apiToken) {
    response.status(400).json({ error: "Введите ID инстанса и API Token" });
    return;
  }

  const requestedPath = request.query.path;
  const path = Array.isArray(request.query.path)
    ? request.query.path
    : [request.query.path].filter(Boolean);

  const apiMethod = path[0];

  const allowedMethods = [
    "getStateInstance",
    "checkAccount",
    "sendMessage",
    "receiveNotification",
    "deleteNotification",
  ];

  if (!allowedMethods.includes(apiMethod)) {
    return response.status(400).json({
      error: "Некорректный метод GREEN-API",
    });
  }

  if (!apiMethod || !/^[a-zA-Z]+(?:\/\d+)?$/.test(apiMethod)) {
    response.status(400).json({ error: "Некорректный метод GREEN-API" });
    return;
  }

  if (!["GET", "POST", "DELETE"].includes(request.method)) {
    response.setHeader("Allow", "GET, POST, DELETE");
    response.status(405).json({ error: "Метод не поддерживается" });
    return;
  }

  const url = `${GREEN_API_URL}/waInstance${encodeURIComponent(instanceId)}/${apiMethod}/${encodeURIComponent(apiToken)}`;

  try {
    const apiResponse = await fetch(url, {
      method: request.method,
      headers:
        request.method === "POST"
          ? { "Content-Type": "application/json" }
          : undefined,
      body:
        request.method === "POST"
          ? JSON.stringify(request.body || {})
          : undefined,
      signal: AbortSignal.timeout(12000),
    });

    const responseText = await apiResponse.text();
    response.status(apiResponse.status);
    response.setHeader(
      "Content-Type",
      apiResponse.headers.get("content-type") || "application/json",
    );
    response.send(responseText);
  } catch (error) {
    response.status(502).json({
      error:
        error instanceof Error
          ? error.message
          : "Не удалось связаться с GREEN-API",
    });
  }
}
