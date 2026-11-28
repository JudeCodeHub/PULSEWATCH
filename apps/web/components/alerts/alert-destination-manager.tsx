"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ApiError, apiRequest } from "../../lib/api-client";
import { Button, Feedback, Field } from "../ui";

interface Monitor {
  id: string;
  name: string;
}

interface Destination {
  id: string;
  name: string;
  type: "EMAIL" | "WEBHOOK";
  enabled: boolean;
  verifiedAt: string | null;
  emailMasked?: string;
  urlMasked?: string;
  hasSigningSecret?: boolean;
}

interface Subscription {
  allMonitors: boolean;
  includesFutureMonitors: boolean;
  monitorIds: string[];
  incidentOpened: boolean;
  incidentResolved: boolean;
}

const emptySubscription: Subscription = {
  allMonitors: true,
  includesFutureMonitors: true,
  monitorIds: [],
  incidentOpened: true,
  incidentResolved: true,
};

function errorMessage(cause: unknown, fallback: string) {
  return cause instanceof ApiError || cause instanceof Error
    ? cause.message
    : fallback;
}

export function AlertDestinationManager({
  workspaceId,
}: {
  workspaceId: string;
}) {
  const [destinations, setDestinations] = useState<Destination[]>([]);
  const [monitors, setMonitors] = useState<Monitor[]>([]);
  const [subscriptions, setSubscriptions] = useState<
    Record<string, Subscription>
  >({});
  const [createType, setCreateType] = useState<"EMAIL" | "WEBHOOK">("EMAIL");
  const [busy, setBusy] = useState<string>();
  const [message, setMessage] = useState<string>();
  const [error, setError] = useState<string>();

  const base = `/api/v1/workspaces/${workspaceId}/alert-destinations` as const;
  const load = useCallback(async () => {
    try {
      const [destinationItems, monitorPage] = await Promise.all([
        apiRequest<Destination[]>(base),
        apiRequest<{ items: Monitor[] }>(
          `/api/v1/workspaces/${workspaceId}/monitors?limit=100`,
        ),
      ]);
      const subscriptionEntries = await Promise.all(
        destinationItems.map(
          async (destination) =>
            [
              destination.id,
              await apiRequest<Subscription>(
                `${base}/${destination.id}/subscriptions`,
              ),
            ] as const,
        ),
      );
      setDestinations(destinationItems);
      setMonitors(monitorPage.items);
      setSubscriptions(Object.fromEntries(subscriptionEntries));
      setError(undefined);
    } catch (cause) {
      setError(errorMessage(cause, "Alert destinations could not be loaded."));
    }
  }, [base, workspaceId]);

  useEffect(() => void Promise.resolve().then(load), [load]);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    try {
      setBusy("create");
      setError(undefined);
      await apiRequest(`${base}/${createType.toLowerCase()}`, {
        method: "POST",
        body: {
          name: String(values.get("name")),
          ...(createType === "EMAIL"
            ? { email: String(values.get("destination")) }
            : { url: String(values.get("destination")) }),
        },
      });
      setMessage(
        createType === "EMAIL"
          ? "Destination created. Check the recipient inbox to verify it."
          : "Webhook destination created securely.",
      );
      form.reset();
      await load();
    } catch (cause) {
      setError(errorMessage(cause, "Destination could not be created."));
    } finally {
      setBusy(undefined);
    }
  }

  async function toggle(destination: Destination) {
    try {
      setBusy(destination.id);
      await apiRequest(`${base}/${destination.id}`, {
        method: "PATCH",
        body: { enabled: !destination.enabled },
      });
      setMessage(
        destination.enabled ? "Destination disabled." : "Destination enabled.",
      );
      await load();
    } catch (cause) {
      setError(errorMessage(cause, "Destination could not be updated."));
    } finally {
      setBusy(undefined);
    }
  }

  async function remove(destination: Destination) {
    if (!globalThis.confirm(`Delete “${destination.name}”?`)) return;
    try {
      setBusy(destination.id);
      await apiRequest(`${base}/${destination.id}`, { method: "DELETE" });
      setMessage("Destination deleted.");
      await load();
    } catch (cause) {
      setError(errorMessage(cause, "Destination could not be deleted."));
    } finally {
      setBusy(undefined);
    }
  }

  async function test(destination: Destination) {
    try {
      setBusy(destination.id);
      const result = await apiRequest<{
        successful: boolean;
        testedAt: string;
      }>(`${base}/${destination.id}/test`, { method: "POST" });
      setMessage(
        `Test delivered at ${new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(result.testedAt))}.`,
      );
      setError(undefined);
    } catch (cause) {
      setError(errorMessage(cause, "Destination test failed."));
    } finally {
      setBusy(undefined);
    }
  }

  function changeSubscription(
    destinationId: string,
    change: Partial<Subscription>,
  ) {
    setSubscriptions((current) => ({
      ...current,
      [destinationId]: {
        ...(current[destinationId] ?? emptySubscription),
        ...change,
      },
    }));
  }

  async function saveSubscription(destinationId: string) {
    const subscription = subscriptions[destinationId] ?? emptySubscription;
    try {
      setBusy(destinationId);
      await apiRequest(`${base}/${destinationId}/subscriptions`, {
        method: "PUT",
        body: {
          allMonitors: subscription.allMonitors,
          monitorIds: subscription.allMonitors ? [] : subscription.monitorIds,
          incidentOpened: subscription.incidentOpened,
          incidentResolved: subscription.incidentResolved,
        },
      });
      setMessage("Alert subscription saved.");
      setError(undefined);
      await load();
    } catch (cause) {
      setError(errorMessage(cause, "Subscription could not be saved."));
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <div className="destination-layout">
      {message && <Feedback tone="success">{message}</Feedback>}
      {error && <Feedback tone="error">{error}</Feedback>}

      <section
        className="destination-card"
        aria-labelledby="create-destination"
      >
        <h2 id="create-destination">Add destination</h2>
        <form className="destination-form" onSubmit={create}>
          <label>
            Destination type
            <select
              value={createType}
              onChange={(event) =>
                setCreateType(event.target.value as "EMAIL" | "WEBHOOK")
              }
            >
              <option value="EMAIL">Email</option>
              <option value="WEBHOOK">HTTPS webhook</option>
            </select>
          </label>
          <Field label="Name" name="name" maxLength={100} required />
          <Field
            label={createType === "EMAIL" ? "Email address" : "HTTPS URL"}
            name="destination"
            type={createType === "EMAIL" ? "email" : "url"}
            maxLength={createType === "EMAIL" ? 320 : 2048}
            required
            hint={
              createType === "EMAIL"
                ? "The recipient must verify this address before tests or alerts."
                : "Credentials and signing secrets remain encrypted and write-only."
            }
          />
          <Button disabled={Boolean(busy)} type="submit">
            Add destination
          </Button>
        </form>
      </section>

      <section aria-labelledby="configured-destinations">
        <h2 id="configured-destinations">Configured destinations</h2>
        {!destinations.length && !error ? (
          <Feedback>No destinations configured yet.</Feedback>
        ) : (
          <ul className="destination-list">
            {destinations.map((destination) => {
              const subscription =
                subscriptions[destination.id] ?? emptySubscription;
              const unverified =
                destination.type === "EMAIL" && !destination.verifiedAt;
              return (
                <li key={destination.id} className="destination-card">
                  <div className="destination-heading">
                    <div>
                      <h3>{destination.name}</h3>
                      <p>
                        {destination.emailMasked ?? destination.urlMasked} ·{" "}
                        {destination.enabled ? "Enabled" : "Disabled"} ·{" "}
                        {unverified ? "Verification pending" : "Ready"}
                      </p>
                    </div>
                    <div className="destination-actions">
                      <Button
                        variant="secondary"
                        disabled={busy === destination.id || unverified}
                        onClick={() => test(destination)}
                      >
                        Send test
                      </Button>
                      <Button
                        variant="secondary"
                        disabled={busy === destination.id}
                        onClick={() => toggle(destination)}
                      >
                        {destination.enabled ? "Disable" : "Enable"}
                      </Button>
                      <Button
                        variant="danger"
                        disabled={busy === destination.id}
                        onClick={() => remove(destination)}
                      >
                        Delete
                      </Button>
                    </div>
                  </div>

                  <fieldset className="subscription-form">
                    <legend>Alert subscription</legend>
                    <label>
                      <input
                        type="radio"
                        name={`scope-${destination.id}`}
                        checked={subscription.allMonitors}
                        onChange={() =>
                          changeSubscription(destination.id, {
                            allMonitors: true,
                            includesFutureMonitors: true,
                            monitorIds: [],
                          })
                        }
                      />
                      All monitors, including future monitors
                    </label>
                    <label>
                      <input
                        type="radio"
                        name={`scope-${destination.id}`}
                        checked={!subscription.allMonitors}
                        onChange={() =>
                          changeSubscription(destination.id, {
                            allMonitors: false,
                            includesFutureMonitors: false,
                          })
                        }
                      />
                      Selected monitors only
                    </label>
                    {!subscription.allMonitors && (
                      <div className="destination-monitor-grid">
                        {monitors.map((monitor) => (
                          <label key={monitor.id}>
                            <input
                              type="checkbox"
                              checked={subscription.monitorIds.includes(
                                monitor.id,
                              )}
                              onChange={(event) =>
                                changeSubscription(destination.id, {
                                  monitorIds: event.target.checked
                                    ? [...subscription.monitorIds, monitor.id]
                                    : subscription.monitorIds.filter(
                                        (id) => id !== monitor.id,
                                      ),
                                })
                              }
                            />
                            {monitor.name}
                          </label>
                        ))}
                      </div>
                    )}
                    <div className="destination-event-grid">
                      <label>
                        <input
                          type="checkbox"
                          checked={subscription.incidentOpened}
                          onChange={(event) =>
                            changeSubscription(destination.id, {
                              incidentOpened: event.target.checked,
                            })
                          }
                        />
                        Incident opened
                      </label>
                      <label>
                        <input
                          type="checkbox"
                          checked={subscription.incidentResolved}
                          onChange={(event) =>
                            changeSubscription(destination.id, {
                              incidentResolved: event.target.checked,
                            })
                          }
                        />
                        Incident resolved
                      </label>
                    </div>
                    <Button
                      variant="secondary"
                      disabled={busy === destination.id}
                      onClick={() => saveSubscription(destination.id)}
                    >
                      Save subscription
                    </Button>
                  </fieldset>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
