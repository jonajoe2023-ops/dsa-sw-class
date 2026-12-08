const host = document.querySelector("#operations");
const specification = await (await fetch("/openapi.json")).json();

function schemaExample(schema) {
  if (schema.example !== undefined) return schema.example;
  if (schema.enum?.length) return schema.enum[0];
  if (schema.type === "integer") return 1;
  if (schema.type === "boolean") return false;
  return "";
}

function requestExample(operation) {
  const schemaRef = operation.requestBody?.content?.["application/json"]?.schema?.$ref;
  if (!schemaRef) return "";
  const schemaName = schemaRef.split("/").pop();
  const schema = specification.components.schemas[schemaName];
  return JSON.stringify(
    Object.fromEntries(
      Object.entries(schema.properties ?? {}).map(([key, value]) => [
        key,
        schemaExample(value),
      ]),
    ),
    null,
    2,
  );
}

for (const [path, methods] of Object.entries(specification.paths)) {
  for (const [method, operation] of Object.entries(methods)) {
    const section = document.createElement("section");
    section.className = "operation";
    const heading = document.createElement("h2");
    heading.textContent = `${method.toUpperCase()} ${path}`;
    section.append(heading);
    const description = document.createElement("p");
    description.textContent = operation.summary;
    section.append(description);
    const responseCodes = document.createElement("p");
    responseCodes.textContent = `Responses: ${Object.entries(operation.responses)
      .map(([status, value]) => `${status} ${value.description}`)
      .join("; ")}`;
    section.append(responseCodes);

    const form = document.createElement("form");
    const pathInputs = new Map();
    const queryInputs = new Map();
    let userIdInput;
    for (const parameter of operation.parameters ?? []) {
      const label = document.createElement("label");
      label.textContent = parameter.name;
      const input = document.createElement("input");
      input.required = parameter.required;
      input.value =
        parameter.in === "query" && parameter.name === "sort" ? "date" : "";
      label.append(input);
      form.append(label);
      if (parameter.in === "path") pathInputs.set(parameter.name, input);
      if (parameter.in === "query") queryInputs.set(parameter.name, input);
      if (parameter.name === "x-user-id") userIdInput = input;
    }

    let bodyInput;
    if (operation.requestBody) {
      const label = document.createElement("label");
      label.textContent = "JSON request body";
      bodyInput = document.createElement("textarea");
      bodyInput.value = requestExample(operation);
      label.append(bodyInput);
      form.append(label);
    }

    const submit = document.createElement("button");
    submit.type = "submit";
    submit.textContent = "Send request";
    form.append(submit);
    const result = document.createElement("pre");
    result.className = "response";
    result.setAttribute("aria-live", "polite");
    section.append(form, result);
    host.append(section);

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      let urlPath = path.replace(/\{([^}]+)\}/g, (_, name) =>
        encodeURIComponent(pathInputs.get(name)?.value ?? ""),
      );
      const url = new URL(urlPath, window.location.origin);
      for (const [name, input] of queryInputs) {
        if (input.value !== "") url.searchParams.set(name, input.value);
      }

      const headers = {};
      if (userIdInput?.value) headers["x-user-id"] = userIdInput.value;
      if (bodyInput) headers["content-type"] = "application/json";
      try {
        const response = await fetch(url, {
          method: method.toUpperCase(),
          headers,
          ...(bodyInput ? { body: bodyInput.value } : {}),
        });
        const text = await response.text();
        result.textContent = `${response.status} ${response.statusText}\n${text}`;
      } catch (error) {
        result.textContent = `Request failed: ${error.message}`;
      }
    });
  }
}
