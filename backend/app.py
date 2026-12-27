from bisect import bisect_right
from functools import lru_cache

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
from youtube_transcript_api import YouTubeTranscriptApi, CouldNotRetrieveTranscript
from langchain_text_splitters import RecursiveCharacterTextSplitter
from langchain_core.prompts import PromptTemplate
from langchain_core.output_parsers import StrOutputParser
from langchain_core.runnables import RunnableParallel, RunnablePassthrough, RunnableLambda
from langchain_groq import ChatGroq
from langchain_community.retrievers import BM25Retriever

load_dotenv()  # reads GROQ_API_KEY from backend/.env
app = FastAPI()

llm = ChatGroq(model="openai/gpt-oss-20b")
parser = StrOutputParser()

prompt = PromptTemplate.from_template("""
You are a helpful assistant.
Answer ONLY from the provided transcript context.
If the context is insufficient, just say you don't know.

{context}
Question: {question}
""")

def format_docs(retrieved_docs):
    return "\n\n".join(doc.page_content for doc in retrieved_docs)

# sequential: format the docs, fill the prompt, call the model, parse
answer_chain = (
    RunnableParallel({
        "context": RunnableLambda(lambda x: format_docs(x["docs"])),
        "question": RunnableLambda(lambda x: x["question"]),
    })
    | prompt | llm | parser
)

@lru_cache(maxsize=20)
def build_chain(video_id):
    lines = YouTubeTranscriptApi().fetch(
        video_id, languages=["en", "hi"]).to_raw_data()

    # remember where each line begins, to recover timestamps
    offsets, position = [], 0
    for line in lines:
        offsets.append(position)
        position += len(line["text"]) + 1
    transcript = " ".join(line["text"] for line in lines)

    splitter = RecursiveCharacterTextSplitter(
        chunk_size=1000, chunk_overlap=200, add_start_index=True)
    chunks = splitter.create_documents([transcript])
    for chunk in chunks:
        i = bisect_right(offsets, chunk.metadata["start_index"]) - 1
        chunk.metadata["start"] = int(lines[i]["start"])

    retriever = BM25Retriever.from_documents(
        chunks, k=4, preprocess_func=lambda t: t.lower().split())

    # parallel: retrieve docs and pass the question through
    parallel_chain = RunnableParallel({
        "docs": retriever,
        "question": RunnablePassthrough(),
    })

    # parallel: generate the answer and collect timestamps
    output_chain = RunnableParallel({
        "answer": answer_chain,
        "times": RunnableLambda(
            lambda x: sorted(d.metadata["start"] for d in x["docs"])),
    })

    return parallel_chain | output_chain

class Query(BaseModel):
    video_id: str
    question: str

@app.post("/ask")
def ask(q: Query):
    try:
        main_chain = build_chain(q.video_id)
    except CouldNotRetrieveTranscript as e:
        raise HTTPException(
            status_code=400,
            detail=f"Couldn't get a transcript ({type(e).__name__}).")
    return main_chain.invoke(q.question)