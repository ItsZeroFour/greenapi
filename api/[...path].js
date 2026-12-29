const GREEN_API_URL = "https://api.green-api.com";

export default async function handler(request, response) {
  const instanceId = request.headers["x-green-api-instance-id"];
  const apiToken = request.headers["x-green-api-token"];

  if (!instanceId || !apiToken) {
    return response.status(400).json({
      error: "Введите ID инстанса и API Token",
    });
  }

  let pathParts = [];

  if (Array.isArray(request.query?.path)) {
    pathParts = request.query.path;
  } else if (typeof request.query?.path === "string") {
    pathParts = request.query.path.split("/");
  } else {
    const url = new URL(request.url, "https://localhost");
    pathParts = url.pathname.split("/").filter(Boolean);

    if (pathParts[0] === "api") {
      pathParts.shift();
    }
  }

  pathParts = pathParts.filter(Boolean);

  const apiMethod = pathParts[0];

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
      receivedPath: pathParts,
    });
  }

  if (
    apiMethod === "deleteNotification" &&
    (pathParts.length !== 2 || !/^\d+$/.test(pathParts[1]))
  ) {
    return response.status(400).json({
      error: "Не указан корректный receiptId",
    });
  }

  if (apiMethod !== "deleteNotification" && pathParts.length !== 1) {
    return response.status(400).json({
      error: "Некорректный путь GREEN-API",
    });
  }

  if (!["GET", "POST", "DELETE"].includes(request.method)) {
    response.setHeader("Allow", "GET, POST, DELETE");
    return response.status(405).json({
      error: "Метод не поддерживается",
    });
  }

  const endpoint = pathParts.join("/");

  const url =
    `${GREEN_API_URL}/waInstance${encodeURIComponent(instanceId)}` +
    `/${endpoint}/${encodeURIComponent(apiToken)}`;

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

    return response.send(responseText);
  } catch (error) {
    return response.status(502).json({
      error:
        error instanceof Error
          ? error.message
          : "Не удалось связаться с GREEN-API",
    });
  }
}
