// Whether a Worker just made will ever run. `new Worker()` coming back is no
// answer. Where the page's policy refuses the script (the desktop app's page
// took scripts from the app alone, and the PDF reader's worker starts from a
// blob), today's engines hand back a Worker that never starts and say so
// afterwards, in an "error" event; older ones threw. An engine without
// module workers reads the module as a plain script and stops at its first
// export, the same way.
//
// pdf.js checks none of that for a worker it is handed
// (GlobalWorkerOptions.workerPort): it posts the book to the port and waits
// for an answer, so a worker that never started left an import on "Opening
// the book..." for good, with no request sent and nothing to tell the GM.
// A worker is therefore handed over only once it has spoken (pdf.js's
// worker posts "ready" as soon as its script has run). One that fails
// first, or says nothing for too long, is stopped and the promise rejects
// with why, and the caller reads on the page's own thread instead.
//
// Pure: the worker is whatever `create` makes, so a test stands one in.

type StartingWorker = Pick<Worker, "addEventListener" | "removeEventListener" | "terminate">;

// How long a worker may take to speak. A refusal arrives at once and a
// phone starts the reader's worker in a second or two, so this only bounds
// an engine that neither starts a worker nor says why; running out of it
// costs nothing but the slower reading on the page's own thread.
const WORKER_ANSWER_MS = 10_000;

export function answeringWorker<W extends StartingWorker>(create: () => W, waitMs = WORKER_ANSWER_MS): Promise<W> {
  return new Promise((resolve, reject) => {
    // An engine that refuses outright throws here, which rejects.
    const worker = create();
    const settle = (failure?: string) => {
      clearTimeout(timer);
      worker.removeEventListener("message", onMessage);
      worker.removeEventListener("error", onError);
      if (failure === undefined) resolve(worker);
      else {
        worker.terminate();
        reject(new Error(failure));
      }
    };
    const onMessage = () => settle();
    const onError = (event: Event) => {
      // Answered here, by reading without the worker: not also an uncaught
      // error of the page.
      event.preventDefault();
      settle("the worker reported an error before it answered");
    };
    const timer = setTimeout(() => settle(`the worker did not answer within ${waitMs} ms`), waitMs);
    worker.addEventListener("message", onMessage);
    worker.addEventListener("error", onError);
  });
}
