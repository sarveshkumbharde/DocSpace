import { StarterKit } from "@tiptap/starter-kit";
export const extensions = [
  StarterKit.configure({
    heading: { levels: [1, 2, 3] },
    link: false,
    codeBlock: false,
    code: false,
    strike: false,
    horizontalRule: false,
    blockquote: false,
    trailingNode: false,
  }),
];
