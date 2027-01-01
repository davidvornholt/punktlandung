// This repository's own lint rules. Turn each one on below the marker in
// bunfig.toml, as `repository/<name>`.

// Rejects giving a new row its ID on the server. When the answer to a save is
// lost on the way, the browser sends the save again, and with a new ID each
// time the database keeps both. The form makes the ID once and sends it with
// every try, so the second one meets the row of the first.
const noServerMadeRowId = {
  meta: {
    type: 'problem',
    messages: {
      found:
        'Take the ID from the submission instead. A save that is repeated because its answer was lost gets a new ID here and is stored twice.',
    },
    schema: [],
  },
  create: (context) => ({
    CallExpression: (node) => {
      const { callee } = node;
      if (
        callee.type === 'MemberExpression' &&
        callee.object.name === 'crypto' &&
        callee.property.name === 'randomUUID'
      ) {
        context.report({ node, messageId: 'found' });
      }
    },
  }),
};

export default {
  meta: { name: 'repository' },
  rules: { 'no-server-made-row-id': noServerMadeRowId },
};
