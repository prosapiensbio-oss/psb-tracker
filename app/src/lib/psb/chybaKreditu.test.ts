import { expect, test } from "bun:test";
import { hlaskaKreditu, ODKAZ_KREDIT } from "./chybaKreditu";

test("došlý kredit povie dôvod a dá odkaz", () => {
  const h = hlaskaKreditu('api_error 400: {"type":"error","error":{"type":"invalid_request_error","message":"Your credit balance is too low to access the Anthropic API."}}');
  expect(h).toContain("Došiel kredit");
  expect(h).toContain(`(${ODKAZ_KREDIT})`);
});

test("iná chyba modelu sa za kredit nevydáva", () => {
  expect(hlaskaKreditu('api_error 529: {"error":{"type":"overloaded_error","message":"Overloaded"}}')).toBeNull();
  expect(hlaskaKreditu(undefined)).toBeNull();
});
