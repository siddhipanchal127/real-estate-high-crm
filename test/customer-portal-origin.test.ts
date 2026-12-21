import assert from "node:assert/strict";
import { test } from "node:test";
import { isSameOriginRequest } from "../customer-portal/src/lib/same-origin";

function request(url: string, headers: HeadersInit): Request {
  return new Request(url, { headers });
}

function withEnvironment<T>(
  values: Record<string, string | undefined>,
  callback: () => T,
): T {
  const previous = new Map<string, string | undefined>();
  for (const [name, value] of Object.entries(values)) {
    previous.set(name, process.env[name]);
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }

  try {
    return callback();
  } finally {
    for (const [name, value] of previous) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}

const renderEnvironment = {
  NODE_ENV: "production",
  RENDER: "true",
  RENDER_EXTERNAL_HOSTNAME: "portal.onrender.com",
  CUSTOMER_PORTAL_ALLOWED_ORIGINS: undefined,
};

test("accepts Render's configured service hostname despite forwarded headers", () => {
  withEnvironment(renderEnvironment, () => {
    assert.equal(
      isSameOriginRequest(
        request("http://internal-service:3000/api/customer/me", {
          host: "internal-service:3000",
          "x-forwarded-host": "attacker.example.test",
          "x-forwarded-proto": "http",
          origin: "https://portal.onrender.com",
        }),
      ),
      true,
    );
  });
});

test("accepts explicitly configured custom domains", () => {
  withEnvironment(
    {
      ...renderEnvironment,
      CUSTOMER_PORTAL_ALLOWED_ORIGINS: "https://customers.example.test",
    },
    () => {
      assert.equal(
        isSameOriginRequest(
          request("http://internal-service:3000/api/customer/me", {
            "x-forwarded-host": "attacker.example.test",
            "x-forwarded-proto": "https",
            origin: "https://customers.example.test",
          }),
        ),
        true,
      );
    },
  );
});

test("rejects an unapproved origin even when forwarded headers match it", () => {
  withEnvironment(renderEnvironment, () => {
    assert.equal(
      isSameOriginRequest(
        request("http://internal-service:3000/api/customer/me", {
          "x-forwarded-host": "attacker.example.test",
          "x-forwarded-proto": "https",
          origin: "https://attacker.example.test",
        }),
      ),
      false,
    );
  });
});

test("rejects a missing origin", () => {
  withEnvironment(renderEnvironment, () => {
    assert.equal(
      isSameOriginRequest(
        request("https://portal.onrender.com/api/session/logout", {}),
      ),
      false,
    );
  });
});

test("rejects malformed or insecure production origin configuration", () => {
  withEnvironment(
    {
      ...renderEnvironment,
      CUSTOMER_PORTAL_ALLOWED_ORIGINS:
        "https://customers.example.test/path",
    },
    () => {
      assert.throws(
        () =>
          isSameOriginRequest(
            request("https://customers.example.test/api/session/logout", {
              origin: "https://customers.example.test",
            }),
          ),
        /CUSTOMER_PORTAL_ALLOWED_ORIGINS/,
      );
    },
  );

  withEnvironment(
    {
      ...renderEnvironment,
      RENDER: undefined,
      RENDER_EXTERNAL_HOSTNAME: undefined,
      CUSTOMER_PORTAL_ALLOWED_ORIGINS: "http://customers.example.test",
    },
    () => {
      assert.throws(
        () =>
          isSameOriginRequest(
            request("http://customers.example.test/api/session/logout", {
              origin: "http://customers.example.test",
            }),
          ),
        /CUSTOMER_PORTAL_ALLOWED_ORIGINS/,
      );
    },
  );
});

test("allows the standard local portal origins for development when none is configured", () => {
  withEnvironment(
    {
      NODE_ENV: "development",
      RENDER: undefined,
      RENDER_EXTERNAL_HOSTNAME: undefined,
      CUSTOMER_PORTAL_ALLOWED_ORIGINS: undefined,
    },
    () => {
      for (const origin of ["http://localhost:3000", "http://localhost:3001"]) {
        assert.equal(
          isSameOriginRequest(
            request(`${origin}/api/session/logout`, { origin }),
          ),
          true,
        );
      }
      assert.equal(
        isSameOriginRequest(
          request("http://127.0.0.1:3001/api/session/logout", {
            origin: "http://127.0.0.1:3001",
          }),
        ),
        false,
      );
    },
  );
});
