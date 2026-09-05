import { isOperationRequest, type OperationResponse } from "../lib/operations/protocol";
import { createOperationDispatcher } from "./dispatcher";

// Keep worker-specific globals out of the app-wide DOM TypeScript lib. This
// module is a Worker entry only and is never imported by a React component.
const scope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<unknown>) => void) | null;
  postMessage(message: OperationResponse, transfer?: Transferable[]): void;
};

const dispatcher = createOperationDispatcher((message, transfer) => {
  scope.postMessage(message, transfer ?? []);
});

scope.onmessage = (event) => {
  if (isOperationRequest(event.data)) void dispatcher.dispatch(event.data);
};
